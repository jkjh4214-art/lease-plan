/* ==========================================================================
   전세플랜 LeasePlan — D-day 계산 엔진 (engine.js)
   대상: 전세(주택임대차) 계약의 전 생애주기 날짜 계산 + .ics 캘린더 생성
   근거(2026-12-15 확인, 국가법령정보센터·법제처 생활법령·대법원 판례):
     · 주택임대차보호법 [시행 2026.1.2., 법률 제21065호]
        제3조 제1항: 주택 인도 + 주민등록(전입신고)을 마친 때에는 그 다음 날부터 제3자에 대항
                      (대법원 1999.5.25. 99다9981 — 다음 날 0시)
        제3조의2 제2항: 대항요건 + 임대차계약증서상 확정일자를 갖춘 임차인의 우선변제권
                      (대법원 1997.12.12. 97다22393, 1999.3.23. 98다46938 —
                       확정일자를 대항요건 구비일과 같거나 이전에 받으면 대항요건 구비 다음 날 0시,
                       이후에 받으면 확정일자 받은 날)
        제6조 제1항: 임대인은 기간이 끝나기 6개월 전부터 2개월 전까지 갱신거절·조건변경 통지,
                      임차인은 2개월 전까지 통지. 기간 안에 통지하지 않으면 묵시적 갱신(존속기간 2년)
        제6조 제2항: 묵시적 갱신 시 존속기간 2년
        제6조의2: 묵시적 갱신 후 임차인은 언제든 해지 통지 가능,
                  임대인이 통지를 받은 날부터 3개월이 지나면 효력 발생
        제6조의3: 계약갱신요구권 — 제6조 제1항 전단의 기간(6개월 전~2개월 전) 이내 행사, 1회, 2년
     · 민법 제157조(초일 불산입), 제160조(역에 의한 계산, 최종월에 해당일이 없으면 그 달 말일)
     · 서울중앙지법 2024.11.7. 2024가단5084697: 만료시점(만기일 24:00)에서 역산한 2개월 전까지
       통지가 도달하면 적법 — 결과적으로 "만기일에서 같은 날짜로 2개월 역산한 날(그 달에 없으면 말일)"
     · HUG 전세반환보증(2026-10-30 신청분부터 상품명 변경·사전한도심사 도입)
        신규: 잔금지급일과 전입신고일 중 늦은 날로부터 계약기간 1/2 경과 전까지 본심사 신청
        사전한도심사: 전세계약 체결일부터 계약시작일 14일 전까지 안심전세앱에서 신청
        갱신: 갱신 계약기간의 1/2 경과 전까지
     · HF 일반전세지킴보증: 임대차계약기간의 1/2 경과 전까지 (전세자금보증 이용자만)
     · SGI 전세금보장신용보험: 계약기간 1/2 경과 전, 24개월 초과 계약은 12개월 경과 전
   의존성 없음. 브라우저(window.LeasePlan)와 Node(module.exports) 모두 동작.
   ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LeasePlan = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DAY = 86400000;
  var RULES = {
    version: '2026.12',
    asOf: '2026-12-15',
    basis: '주택임대차보호법 제3조·제3조의2·제6조·제6조의2·제6조의3, 민법 제157조·제160조',
    renewNoticeMonths: 6,      // 임대인 통지 가능 시작: 만기 6개월 전
    renewDeadlineMonths: 2,    // 통지 마감(도달): 만기 2개월 전
    implicitRenewYears: 2,     // 묵시적 갱신 존속기간
    terminationMonths: 3,      // 해지 통지 효력: 도달일부터 3개월
    guaranteeAdvanceDays: 14,  // 보증보험 사전 신청 권장(마감 2주 전)
    hugPrecheckDays: 14,       // HUG 사전한도심사: 계약시작일 14일 전까지
    sgiLongTermMonths: 24      // SGI: 24개월 초과 계약은 12개월
  };

  /* ── 날짜 유틸 (UTC 기준: 시간대에 따른 하루 밀림 방지) ────────────── */
  function lastDayOfMonth(y, m) {
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }

  function isLeap(y) {
    return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  }

  function parseDate(s) {
    if (typeof s !== 'string') return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12) return null;
    if (d < 1 || d > lastDayOfMonth(y, mo)) return null;
    if (y < 1900 || y > 2200) return null;
    return Date.UTC(y, mo - 1, d);
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function fmt(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function compact(ms) {
    var d = new Date(ms);
    return '' + d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate());
  }

  function addDays(ms, n) { return ms + n * DAY; }
  function daysBetween(a, b) { return Math.round((b - a) / DAY); }

  /** 역월 이동(내부): 그 달에 같은 날짜가 없어 말일로 보정했는지 함께 반환 */
  function shiftMonthsInfo(ms, n) {
    var d = new Date(ms);
    var y = d.getUTCFullYear();
    var m = d.getUTCMonth() + 1;
    var day = d.getUTCDate();
    var total = (y * 12) + (m - 1) + n;
    var ny = Math.floor(total / 12);
    var nm = (total % 12 + 12) % 12 + 1;
    var last = lastDayOfMonth(ny, nm);
    var nd = Math.min(day, last);
    return { ms: Date.UTC(ny, nm - 1, nd), clamped: day > last };
  }

  /** 역월 계산: 같은 날짜로 n개월 이동, 그 달에 없는 날짜면 말일(민법 제160조 제3항) */
  function shiftMonths(ms, n) {
    return shiftMonthsInfo(ms, n).ms;
  }

  function isValidDate(s) { return parseDate(s) !== null; }

  /* ── 핵심 날짜 규칙 ─────────────────────────────────────────────── */
  /** 대항력 발생: 인도 + 전입신고를 모두 마친 다음 날 0시 (제3조 제1항) */
  function possessionDate(handoverDate, moveInDate) {
    var a = parseDate(handoverDate), b = parseDate(moveInDate);
    if (a === null || b === null) return null;
    return fmt(addDays(Math.max(a, b), 1));
  }

  /**
   * 우선변제권 발생일 (제3조의2 제2항, 97다22393)
   *  - 확정일자를 대항요건 구비일(인도·전입 중 늦은 날)과 같거나 이전에 받음 → 대항력 발생일(다음 날 0시)
   *  - 이후에 받음 → 확정일자 받은 날
   */
  function priorityRight(handoverDate, moveInDate, fixedDate) {
    var a = parseDate(handoverDate), b = parseDate(moveInDate), f = parseDate(fixedDate);
    if (a === null || b === null) return null;
    var base = Math.max(a, b);
    var possession = addDays(base, 1);
    if (f === null) {
      return { date: null, hasFixed: false, possessionDate: fmt(possession), delayed: false, fixedAfter: false };
    }
    if (f <= base) {
      return { date: fmt(possession), hasFixed: true, possessionDate: fmt(possession), delayed: false, fixedAfter: false };
    }
    return { date: fmt(f), hasFixed: true, possessionDate: fmt(possession), delayed: true, fixedAfter: true };
  }

  /** 임대인·임차인 통지 가능 시작일: 만기 6개월 전 (제6조 제1항) */
  function renewWindowStart(endDate) {
    var e = parseDate(endDate);
    if (e === null) return null;
    return fmt(shiftMonths(e, -RULES.renewNoticeMonths));
  }

  /**
   * 통지 마감일: 만기 2개월 전까지 (도달 기준)
   * 법원 실무(2024가단5084697)와 같은 결과가 되는 단순 역산 — 만기일에서 같은 날짜로 2개월
   * 역산하고, 그 달에 같은 날짜가 없으면 말일(민법 제160조 제3항).
   */
  function noticeDeadline(endDate, months) {
    var e = parseDate(endDate);
    if (e === null) return null;
    var n = (typeof months === 'number') ? months : RULES.renewDeadlineMonths;
    return fmt(shiftMonths(e, -n));
  }

  /** 계약갱신요구권 행사 마감일 (제6조의3) — 통지 마감과 같은 날 */
  function renewalRequestDeadline(endDate) {
    return noticeDeadline(endDate, RULES.renewDeadlineMonths);
  }

  /** 묵시적 갱신 시 새 만기 (존속기간 2년, 제6조 제2항) */
  function implicitRenewalEnd(endDate) {
    var e = parseDate(endDate);
    if (e === null) return null;
    // 새 기간은 만기 다음 날부터 2년: 만기 + 24개월의 전날
    return fmt(shiftMonths(addDays(e, 1), RULES.implicitRenewYears * 12 - 0) - DAY);
  }

  /**
   * 묵시적 갱신 후 해지 효력 발생일 (제6조의2 제2항)
   * "임대인이 통지를 받은 날부터 3개월이 지나면 효력 발생"
   *  - 초일 불산입 → 기산일 = 도달일 + 1일
   *  - 3개월 후 같은 날짜(그 달에 없으면 말일)의 24시에 기간 만료 → 다음 날 0시 효력 발생
   * 예: 2027-11-30 도달 → 기산 12/1 → 3개월 만료 2028-02-29 24:00 → 2028-03-01 효력
   */
  function terminationEffective(arrivalDate) {
    var a = parseDate(arrivalDate);
    if (a === null) return null;
    var start = addDays(a, 1);
    var expiry = shiftMonths(start, RULES.terminationMonths); // 기간 만료일(24시)
    return { effective: fmt(expiry), periodEnd: fmt(addDays(expiry, -1)), arrival: fmt(a) };
  }

  /**
   * 전세보증보험 신청 마감 (HUG 신규 기준: 잔금지급일·전입신고일 중 늦은 날부터 계약기간 1/2 경과 전)
   * @returns {{basisDate, totalDays, halfDays, halfMark, deadline, recommendedBy, isLongTerm}}
   */
  function guaranteeDeadline(handoverDate, moveInDate, endDate) {
    var a = parseDate(handoverDate), b = parseDate(moveInDate), e = parseDate(endDate);
    if (a === null || b === null || e === null) return null;
    var basis = Math.max(a, b);                    // HUG 기산일 = 둘 중 늦은 날
    var totalDays = daysBetween(a, e);              // 잔금일 ~ 만기 전날까지의 계약일수
    if (totalDays <= 0) return null;
    var halfDays = Math.ceil(totalDays / 2);
    var halfMark = addDays(basis, halfDays);        // 1/2이 지나는 날
    var deadline = addDays(halfMark, -1);           // 그 전날까지 신청
    return {
      basisDate: fmt(basis),
      totalDays: totalDays,
      halfDays: halfDays,
      halfMark: fmt(halfMark),
      deadline: fmt(deadline),
      recommendedBy: fmt(addDays(deadline, -RULES.guaranteeAdvanceDays)),
      isLongTerm: totalDays > 731   // SGI: 24개월 초과(2년 계약 730일은 해당 없음)
    };
  }

  /** HUG 사전한도심사 마감: 계약시작일(잔금일) 14일 전 */
  function hugPrecheckDeadline(balanceDate) {
    var b = parseDate(balanceDate);
    if (b === null) return null;
    return fmt(addDays(b, -RULES.hugPrecheckDays));
  }

  /**
   * 만기일 자동 계산: 개시일 + 기간(년) − 1일 (계약서 관행)
   * 단, 그 달에 같은 날짜가 없어 말일로 보정되는 경우(예: 2/29 개시 1년)에는
   * 민법 제160조 제3항에 따라 그 달 말일이 기간 만료일이 됩니다.
   */
  function endDateFromTerm(startDate, years) {
    var s = parseDate(startDate);
    if (s === null || !years) return null;
    var info = shiftMonthsInfo(s, Math.round(years * 12));
    return fmt(info.clamped ? info.ms : addDays(info.ms, -1));
  }

  /** 오늘 기준 D-day (오늘 = 0, 지난 날짜 = 음수) */
  function dday(today, target) {
    var t = parseDate(today), g = parseDate(target);
    if (t === null || g === null) return null;
    return daysBetween(t, g);
  }

  function statusOf(diff) {
    if (diff === null) return 'unknown';
    if (diff < 0) return 'past';
    if (diff === 0) return 'today';
    if (diff <= 14) return 'soon';
    return 'upcoming';
  }

  /* ── 타임라인 ───────────────────────────────────────────────────── */
  function event(key, date, title, desc, opts) {
    var o = opts || {};
    return {
      key: key,
      date: date,
      title: title,
      desc: desc,
      category: o.category || '기타',
      kind: o.kind || 'event',       // event | deadline | start | check
      alarmDays: o.alarmDays || [],
      ics: o.ics !== false,
      amount: o.amount || null
    };
  }

  /**
   * @param {object} input
   *  contractDate  계약 체결일
   *  balanceDate   잔금·입주일(전입예정일)
   *  moveInDate    전입신고일 (없으면 잔금일)
   *  fixedDate     확정일자 받은 날 ('' 이면 미확인)
   *  endMode       'date' | 'term'
   *  endDate       만기일
   *  termYears     기간(년) — endMode==='term' 일 때
   *  guarantee     'none' | 'planned' | 'joined'
   *  deposit       전세보증금(원)
   *  noticeDate    묵시적 갱신 후 해지 통지 도달일(선택)
   *  today         기준일 (없으면 오늘)
   */
  function buildTimeline(input) {
    var inp = input || {};
    var errors = [];
    var contract = parseDate(inp.contractDate);
    var balance = parseDate(inp.balanceDate);
    var moveIn = inp.moveInDate ? parseDate(inp.moveInDate) : balance;
    var fixed = inp.fixedDate ? parseDate(inp.fixedDate) : null;
    var end;
    if (inp.endMode === 'term') {
      end = parseDate(endDateFromTerm(inp.balanceDate, inp.termYears || 2));
    } else {
      end = parseDate(inp.endDate);
    }
    var todayStr = inp.today || todayISO();
    var today = parseDate(todayStr);

    if (contract === null) errors.push('계약 체결일을 확인해 주세요.');
    if (balance === null) errors.push('잔금·입주일을 확인해 주세요.');
    if (moveIn === null) errors.push('전입신고일을 확인해 주세요.');
    if (end === null) errors.push('계약 만기일을 확인해 주세요.');
    if (contract !== null && balance !== null && contract > balance) {
      errors.push('계약 체결일이 잔금·입주일보다 늦습니다.');
    }
    if (balance !== null && end !== null && balance >= end) {
      errors.push('만기일이 잔금·입주일보다 빠릅니다.');
    }
    if (fixed !== null && contract !== null && fixed < contract) {
      errors.push('확정일자가 계약 체결일보다 빠릅니다.');
    }

    var events = [];
    var guarantee = inp.guarantee || 'none';

    if (errors.length === 0) {
      var cS = fmt(contract), bS = fmt(balance), mS = fmt(moveIn), eS = fmt(end);
      var fixedS = fixed === null ? null : fmt(fixed);
      var poss = possessionDate(bS, mS);
      var prio = priorityRight(bS, mS, fixedS);
      var gd = guaranteeDeadline(bS, mS, eS);
      var precheck = hugPrecheckDeadline(bS);
      var windowStart = renewWindowStart(eS);
      var deadline = noticeDeadline(eS);
      var newEnd = implicitRenewalEnd(eS);

      events.push(event('contract', cS,
        '전세계약 체결',
        '계약서 특약 확인 — 잔금일 당일 근저당·가압류 등 등기 금지, 보증보험 거절 시 계약 해제·계약금 반환, 관리비 정산 기준. 임대인의 납세증명서·미납국세 열람 동의와 등기부등본 갑구·을구(근저당)를 이 날 다시 확인합니다.',
        { category: '계약', kind: 'check', alarmDays: [7, 1] }));

      if (guarantee !== 'joined') {
        events.push(event('hug-precheck', precheck,
          'HUG 사전한도심사 마감 (계약시작 14일 전)',
          '계약 체결일부터 이 날까지 안심전세앱에서 사전한도심사를 신청할 수 있습니다(2026-10-30 신청분부터 시행). 잔금 전에 보증 가입 가능 여부를 확인하면 보증이 거절될 때 계약금을 지키는 특약을 쓸 수 있습니다. 아파트·주거용 오피스텔·연립·다세대가 대상이고, 계약금 5% 이상 지급·임대차 신고가 요건입니다.',
          { category: '보증', kind: 'deadline', alarmDays: [3, 1] }));
      }

      events.push(event('balance', bS,
        '잔금 지급·열쇠 인도',
        '잔금 직전 등기부등본을 다시 떼어 근저당·가압류가 새로 생기지 않았는지 확인하고, 잔금과 동시에 열쇠를 받아 점유를 넘겨받습니다. 잔금 당일 근저당이 설정되면 다음 날 0시에 생기는 대항력보다 근저당권자가 앞설 수 있습니다.',
        { category: '입주', kind: 'check', alarmDays: [7, 1] }));

      events.push(event('movein', mS,
        '전입신고',
        '주민센터 또는 정부24에서 전입신고를 마칩니다. 전입신고를 한 때에 주민등록이 된 것으로 보므로(제3조 제1항), 이 날짜가 대항력의 출발점입니다.',
        { category: '입주', kind: 'check', alarmDays: [3, 1] }));

      events.push(event('possession', poss,
        '대항력 발생 (0시)',
        '주택 인도와 전입신고를 모두 마친 다음 날 0시부터 제3자(새 집주인·채권자)에게 임대차를 주장할 수 있습니다. 확정일자를 아직 받지 않았다면 이 날 함께 챙기세요.',
        { category: '입주의무', kind: 'event', alarmDays: [1] }));

      if (fixedS) {
        events.push(event('fixed', fixedS,
          '확정일자',
          prio && prio.delayed
            ? '전입신고·인도일보다 늦게 받았습니다. 이 경우 우선변제권은 확정일자 받은 날부터 생기므로, 그사이 설정된 근저당보다 배당 순위가 뒤질 수 있습니다.'
            : '계약서에 확정일자를 받습니다(주민센터·등기소·공증인). 인도·전입신고일과 같거나 이전에 받으면 우선변제권이 대항력 발생일(다음 날 0시)에 함께 생깁니다.',
          { category: '입주', kind: 'check', alarmDays: [1] }));
      }

      if (prio && prio.date) {
        events.push(event('priority', prio.date,
          '우선변제권 발생',
          '경매·공매 때 후순위 채권자보다 보증금을 먼저 받을 수 있는 권리입니다. ' +
          (prio.fixedAfter
            ? '확정일자를 늦게 받아 확정일자 받은 날부터 발생합니다.'
            : '확정일자를 먼저 받았어도 대항요건을 갖춘 다음 날 0시부터 발생합니다.'),
          { category: '입주의무', kind: 'event', alarmDays: [] }));
      }

      if (gd && guarantee !== 'none') {
        events.push(event('guarantee', gd.deadline,
          '전세보증보험 본심사 마감 (계약기간 1/2)',
          'HUG 전세반환보증은 ' + gd.basisDate + '부터 계약기간의 1/2이 지나기 전(' + gd.halfMark + ' 전)까지 신청해야 합니다. ' +
          (gd.isLongTerm ? 'SGI는 24개월 초과 계약이면 12개월이 지나기 전까지입니다. ' : '') +
          '심사·서류 준비 기간을 고려해 ' + gd.recommendedBy + '까지 신청하는 것이 안전합니다.',
          { category: '보증', kind: 'deadline', alarmDays: [7, 1] }));

        events.push(event('guarantee-recommend', gd.recommendedBy,
          '보증보험 신청 권장일 (마감 2주 전)',
          '전입신고·확정일자를 마친 뒤 서류를 갖춰 신청합니다. 보증료와 보증한도(주택가격 × 90% − 선순위채권)는 신청 시점 기준이니 미리 계산해 두세요.',
          { category: '보증', kind: 'start', alarmDays: [1] }));
      }

      events.push(event('renew-window', windowStart,
        '갱신 통지 가능 기간 시작 (만기 6개월 전)',
        '이 날부터 만기 2개월 전까지가 임대인의 갱신거절·조건변경 통지 기간이고, 임차인의 계약갱신요구권 행사 기간입니다. 이 기간 밖의 통지는 효력이 다퉈질 수 있습니다.',
        { category: '만기', kind: 'start', alarmDays: [7] }));

      events.push(event('notice-deadline', deadline,
        '갱신거절·갱신요구 통지 마감 (만기 2개월 전)',
        '이 날까지 통지가 상대방에게 도달해야 합니다. 보낸 날이 아니라 도달한 날 기준이므로 내용증명·문자 모두 1~2주 여유를 두고 보내세요. 임대인·임차인 어느 쪽이든 통지하지 않으면 같은 조건으로 2년 묵시적 갱신됩니다.',
        { category: '만기', kind: 'deadline', alarmDays: [14, 7, 1] }));

      events.push(event('expiry', eS,
        '계약 만기',
        '만기까지 보증금을 돌려받지 못하면 임대차관계가 존속하는 것으로 보므로(제4조 제2항) 바로 이사·명도 의무가 생기지 않습니다. 다만 임차권등기명령 신청 등 권리 보전은 미리 준비하세요.',
        { category: '만기', kind: 'event', alarmDays: [30, 7] }));

      events.push(event('new-end', newEnd,
        '묵시적 갱신 시 새 만기',
        '아무도 통지하지 않으면 만기 다음 날부터 2년 더 같은 조건으로 이어집니다. 새 계약에서도 보증보험 1/2 기한과 다음 만기 통지 기한이 다시 시작됩니다.',
        { category: '만기', kind: 'event', alarmDays: [30], ics: false }));

      if (inp.noticeDate) {
        var term = terminationEffective(inp.noticeDate);
        if (term) {
          events.push(event('notice-arrival', term.arrival,
            '중도해지 통지 도달',
            '묵시적 갱신된 계약은 임차인이 언제든 해지 통지를 할 수 있습니다. 도달일 다음 날부터 3개월이 지나면 효력이 생기므로, 효력 발생일까지의 차임·관리비를 정산해야 합니다.',
            { category: '해지', kind: 'check', alarmDays: [1] }));
          events.push(event('notice-effective', term.effective,
            '해지 효력 발생 (+3개월)',
            '통지를 받은 날부터 3개월이 지난 날 0시에 계약이 끝납니다. 기간 만료일은 ' + term.periodEnd + ' 24시입니다. 이 날까지 보증금 반환·관리비 정산·전출신고를 마치세요.',
            { category: '해지', kind: 'event', alarmDays: [30, 7] }));
        }
      }

      // 정렬: 날짜 → 종류(시작/이벤트 → 마감)
      var kindOrder = { check: 0, event: 1, start: 2, deadline: 3 };
      events.sort(function (x, y) {
        if (x.date === y.date) return (kindOrder[x.kind] || 0) - (kindOrder[y.kind] || 0);
        return x.date < y.date ? -1 : 1;
      });

      var warnings = buildWarnings({
        today: todayStr, fixedS: fixedS, prio: prio, bS: bS, mS: mS, eS: eS,
        deadline: deadline, gd: gd, guarantee: guarantee, noticeDate: inp.noticeDate || null
      });

      var upcoming = null;
      for (var i = 0; i < events.length; i++) {
        var d = dday(todayStr, events[i].date);
        if (d !== null && d >= 0 && events[i].kind !== 'start') { upcoming = events[i]; break; }
      }

      return {
        ok: true,
        errors: [],
        today: todayStr,
        contract: cS,
        balance: bS,
        moveIn: mS,
        fixed: fixedS,
        end: eS,
        endMode: inp.endMode || 'date',
        termYears: inp.termYears || null,
        deposit: inp.deposit || 0,
        guarantee: guarantee,
        possession: poss,
        priority: prio,
        guaranteeDeadline: gd,
        precheckDeadline: precheck,
        windowStart: windowStart,
        noticeDeadline: deadline,
        renewalRequestDeadline: deadline,
        renewalEnd: newEnd,
        termination: inp.noticeDate ? terminationEffective(inp.noticeDate) : null,
        events: events,
        warnings: warnings,
        upcoming: upcoming ? upcoming.key : null
      };
    }

    return { ok: false, errors: errors, today: todayStr, events: [], warnings: [], upcoming: null };
  }

  function buildWarnings(ctx) {
    var w = [];
    if (ctx.prio && !ctx.prio.hasFixed) {
      w.push({ level: 'high', title: '확정일자를 아직 받지 않았습니다',
        text: '확정일자가 없으면 대항력만 있고 우선변제권은 생기지 않습니다. 경매로 집이 넘어가면 후순위 채권자와 같은 순위로 배당받게 됩니다. 입주·전입신고와 함께(또는 그 이전에) 받아 두세요.' });
    }
    if (ctx.prio && ctx.prio.fixedAfter) {
      w.push({ level: 'mid', title: '확정일자가 전입신고보다 늦었습니다',
        text: '우선변제권은 확정일자를 받은 날부터 생깁니다(대법원 97다22393). 그 전에 설정된 근저당이 있으면 배당에서 뒤질 수 있으니, 받는 즉시 등기부등본 을구를 확인하세요.' });
    }
    w.push({ level: 'high', title: '잔금일 당일 근저당 설정 금지 특약을 넣으세요',
      text: '대항력은 인도·전입신고를 마친 다음 날 0시에 생기므로, 잔금일 같은 날 근저당권이 등기되면 임차인이 배당에서 뒤집니다. 특약만으로 등기 효력을 막을 수는 없으니 잔금 직전 등기부등본을 다시 확인하고, 새 근저당이 보이면 잔금을 미루고 확인하세요.' });
    var d = dday(ctx.today, ctx.deadline);
    if (d !== null && d < 0 && ctx.today <= ctx.eS) {
      w.push({ level: 'mid', title: '갱신 통지 기한이 지났습니다',
        text: '만기 2개월 전 통지 마감(' + ctx.deadline + ')이 지났습니다. 아무도 통지하지 않았다면 같은 조건으로 2년 묵시적 갱신된 것으로 봅니다. 지금이라도 중도해지 통지를 하면 도달일부터 3개월 뒤 효력이 생깁니다.' });
    }
    if (ctx.gd && ctx.guarantee !== 'none') {
      var g = dday(ctx.today, ctx.gd.deadline);
      if (g !== null && g < 0) {
        w.push({ level: 'mid', title: '보증보험 1/2 기한이 지났습니다',
          text: 'HUG 전세반환보증은 계약기간의 1/2이 지나면 신규 가입이 어렵습니다. 미분양관리지역이면 만기 6개월 전까지 특례 신청이 가능하니 HUG(1566-9009)에 확인하고, HF·SGI의 다른 상품도 함께 문의하세요.' });
      }
    }
    if (ctx.mS !== ctx.bS) {
      w.push({ level: 'mid', title: '잔금일과 전입신고일이 다릅니다',
        text: '대항력은 둘 중 늦은 날의 다음 날 0시에 생기고, HUG 보증보험 기한도 늦은 날부터 셉니다. 전입신고가 늦어지면 그만큼 보호도 늦어집니다.' });
    }
    if (ctx.noticeDate) {
      w.push({ level: 'low', title: '해지 효력 전까지 차임·관리비 정산',
        text: '해지 통지 효력은 도달일부터 3개월이 지난 날 0시에 생깁니다. 그 전에 나가더라도 정산 기준일은 효력 발생일이므로, 임대인과 정산·원상복구·전출신고 일정을 문서로 남기세요.' });
    }
    return w;
  }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /* ── .ics 생성 ─────────────────────────────────────────────────── */
  function escapeICS(text) {
    return String(text == null ? '' : text)
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r\n|\r|\n/g, '\\n');
  }

  /** RFC 5545: 75옥텟에서 접기(UTF-8 문자는 쪼개지 않음), 이어지는 줄은 공백 1칸 */
  function foldLine(line) {
    var bytes = utf8Bytes(line);
    var totalOctets = 0;
    for (var k = 0; k < bytes.length; k++) totalOctets += bytes[k].len;
    if (totalOctets <= 75) return line;
    var out = [];
    var current = [];
    var currentLen = 0;
    var limit = 75;
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      if (currentLen + b.len > limit) {
        out.push(current.join(''));
        current = [];
        currentLen = 0;
        limit = 74; // 이어줄 공백 1옥텟 제외
      }
      current.push(b.ch);
      currentLen += b.len;
    }
    if (current.length) out.push(current.join(''));
    return out.join('\r\n ');
  }

  function utf8Bytes(str) {
    var res = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      var ch, len;
      if (c < 0x80) { ch = str[i]; len = 1; }
      else if (c < 0x800) { ch = str[i]; len = 2; }
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        ch = str[i] + str[i + 1]; len = 4; i++;
      } else { ch = str[i]; len = 3; }
      res.push({ ch: ch, len: len });
    }
    return res;
  }

  function utcStamp(dateOverride) {
    var d = dateOverride ? new Date(dateOverride) : new Date();
    return d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) + 'T' +
      pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds()) + 'Z';
  }

  /**
   * 종일 일정(VALUE=DATE)으로 .ics 생성 — UTC 변환으로 날짜가 밀리지 않게 함
   * @param {Array} events buildTimeline().events
   * @param {object} opts {calName, stamp, uidDomain}
   */
  function toICS(events, opts) {
    var o = opts || {};
    var stamp = o.stamp || utcStamp();
    var domain = o.uidDomain || 'jkjh4214-art.github.io';
    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//PlanLab//LeasePlan//KO',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:' + escapeICS(o.calName || '전세 계약 D-day (전세플랜)'),
      'X-WR-TIMEZONE:Asia/Seoul'
    ];
    var used = {};
    (events || []).forEach(function (ev) {
      if (!ev || !ev.ics || !isValidDate(ev.date)) return;
      var start = parseDate(ev.date);
      var uidBase = 'leaseplan-' + ev.key + '-' + compact(start);
      used[uidBase] = (used[uidBase] || 0) + 1;
      var uid = uidBase + '@' + domain;
      lines.push('BEGIN:VEVENT');
      lines.push('UID:' + uid + (used[uidBase] > 1 ? '-' + used[uidBase] : ''));
      lines.push('DTSTAMP:' + stamp);
      lines.push('DTSTART;VALUE=DATE:' + compact(start));
      lines.push('DTEND;VALUE=DATE:' + compact(addDays(start, 1)));
      lines.push('SUMMARY:' + escapeICS('[' + (ev.category || '전세') + '] ' + ev.title));
      lines.push('DESCRIPTION:' + escapeICS(ev.desc));
      lines.push('CATEGORIES:' + escapeICS(ev.category || '전세'));
      lines.push('TRANSP:TRANSPARENT');
      (ev.alarmDays || []).forEach(function (days) {
        lines.push('BEGIN:VALARM');
        lines.push('TRIGGER:-P' + Math.abs(days) + 'D');
        lines.push('ACTION:DISPLAY');
        lines.push('DESCRIPTION:' + escapeICS(ev.title + ' — ' + days + '일 전'));
        lines.push('END:VALARM');
      });
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.map(foldLine).join('\r\n') + '\r\n';
  }

  function icsFilename(input) {
    return 'jeonse-' + (input && input.endDate ? input.endDate : 'plan') + '.ics';
  }

  /* ── 요약문 ─────────────────────────────────────────────────────── */
  function formatKR(dateStr) {
    var ms = parseDate(dateStr);
    if (ms === null) return dateStr || '';
    var d = new Date(ms);
    var wd = ['일', '월', '화', '수', '목', '금', '토'][d.getUTCDay()];
    return d.getUTCFullYear() + '. ' + (d.getUTCMonth() + 1) + '. ' + d.getUTCDate() + '.(' + wd + ')';
  }

  function ddayLabel(diff) {
    if (diff === null) return '-';
    if (diff === 0) return 'D-DAY';
    return diff > 0 ? 'D-' + diff : 'D+' + Math.abs(diff);
  }

  function summaryText(result) {
    if (!result || !result.ok) return '';
    var L = [];
    L.push('전세 계약 D-day 정리 (전세플랜)');
    L.push('· 계약 ' + formatKR(result.contract) + ' / 잔금·입주 ' + formatKR(result.balance));
    L.push('· 만기 ' + formatKR(result.end));
    L.push('· 대항력 발생 ' + formatKR(result.possession) + ' 0시');
    if (result.priority && result.priority.date) L.push('· 우선변제권 발생 ' + formatKR(result.priority.date));
    if (result.guaranteeDeadline) L.push('· 보증보험 신청 마감 ' + formatKR(result.guaranteeDeadline.deadline));
    L.push('· 갱신 통지 마감 ' + formatKR(result.noticeDeadline) + ' (도달)');
    if (result.termination) L.push('· 해지 효력 발생 ' + formatKR(result.termination.effective));
    L.push('');
    result.events.forEach(function (ev) {
      var d = dday(result.today, ev.date);
      L.push('[' + ddayLabel(d) + '] ' + ev.date + ' ' + ev.title);
    });
    L.push('');
    L.push('법령: ' + RULES.basis);
    L.push('개인정보 서버 전송 없음 — 브라우저에서만 계산');
    return L.join('\n');
  }

  /** 조건 링크용 쿼리 (숫자·날짜만) */
  function conditionQuery(input) {
    var q = [];
    if (input.contractDate) q.push('c=' + input.contractDate);
    if (input.balanceDate) q.push('b=' + input.balanceDate);
    if (input.moveInDate && input.moveInDate !== input.balanceDate) q.push('m=' + input.moveInDate);
    if (input.fixedDate) q.push('f=' + input.fixedDate);
    if (input.endMode === 'term') {
      q.push('t=' + (input.termYears || 2));
    } else if (input.endDate) {
      q.push('e=' + input.endDate);
    }
    if (input.guarantee && input.guarantee !== 'none') q.push('g=' + input.guarantee);
    if (input.deposit) q.push('d=' + input.deposit);
    if (input.noticeDate) q.push('n=' + input.noticeDate);
    return q.join('&');
  }

  return {
    RULES: RULES,
    // 날짜 유틸
    parseDate: parseDate,
    fmt: fmt,
    compact: compact,
    addDays: addDays,
    daysBetween: daysBetween,
    shiftMonths: shiftMonths,
    lastDayOfMonth: lastDayOfMonth,
    isLeap: isLeap,
    isValidDate: isValidDate,
    todayISO: todayISO,
    // 규칙
    possessionDate: possessionDate,
    priorityRight: priorityRight,
    renewWindowStart: renewWindowStart,
    noticeDeadline: noticeDeadline,
    renewalRequestDeadline: renewalRequestDeadline,
    implicitRenewalEnd: implicitRenewalEnd,
    terminationEffective: terminationEffective,
    guaranteeDeadline: guaranteeDeadline,
    hugPrecheckDeadline: hugPrecheckDeadline,
    endDateFromTerm: endDateFromTerm,
    dday: dday,
    statusOf: statusOf,
    // 산출
    buildTimeline: buildTimeline,
    toICS: toICS,
    icsFilename: icsFilename,
    escapeICS: escapeICS,
    foldLine: foldLine,
    summaryText: summaryText,
    conditionQuery: conditionQuery,
    formatKR: formatKR,
    ddayLabel: ddayLabel
  };
});
