/**
 * Content Script - DOM에서 근무시간 데이터 추출
 *
 * 2026-11 그룹웨어 화면 개편 대응:
 * - "당일 근무 내역"(.work-hour-today) 영역이 없어지고, 오늘 행은 월별 표 안에
 *   is-today-cell / [근무중] 으로 들어온다.
 * - 일자 표기가 "2026-01-13 (화)" 에서 "11.26 (목)" 으로 바뀌어 연도가 빠졌다.
 *   연도·월은 화면 제목("2026년 11월")에서 읽어 "YYYY-MM-DD (요일)" 로 맞춘다.
 * - 열 구성이 바뀌어(실근무·정규근무 추가) 인정휴가 위치가 달라졌으므로,
 *   고정 위치 대신 헤더 이름(th 의 column 클래스 ↔ td 의 column 클래스)으로 찾는다.
 */

(function() {
  const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

  // 구버전: "2026-01-13 (화)"
  const DATE_FULL_RE = /^\s*(\d{4})-(\d{2})-(\d{2})\b/;
  // 신버전: "11.26 (목)"
  const DATE_SHORT_RE = /^\s*(\d{1,2})\.(\d{1,2})(?!\d)/;

  // Element UI 열 식별 클래스 (예: el-table_1_column_6_column_11)
  // 묶음 헤더 아래 열은 "_column_N" 이 한 번 더 붙는다.
  const COLUMN_CLASS_RE = /^el-table_\d+_column_\d+(?:_column_\d+)*$/;

  /** 공백 정리한 텍스트 */
  function cleanText(s) {
    return (s || "").replace(/\s+/g, " ").trim();
  }

  /** td 의 직접 자식 .cell 텍스트 (중첩 테이블 제외) */
  function getTdText(td) {
    const cellDiv = td.querySelector(":scope > .cell");
    return cleanText(cellDiv ? cellDiv.textContent : td.textContent);
  }

  /**
   * 출퇴근 칸 텍스트에서 시각만 뽑는다.
   * 반차 날은 시각 옆에 휴가 칩이 붙어 "18:16 연차" 처럼 나온다.
   * 시각이 없으면("[근무중]", "연차", 빈칸) 원문을 그대로 돌려준다.
   */
  function extractClock(text) {
    const m = (text || "").match(/(?:^|\s)(\d{1,2}:\d{2})(?=\s|$)/);
    return m ? m[1] : (text || "");
  }

  /** td/th 의 열 식별 클래스 */
  function getColumnClass(el) {
    for (const c of el.classList) {
      if (COLUMN_CLASS_RE.test(c)) return c;
    }
    return null;
  }

  /**
   * 화면에 표시된 조회 연·월 ("2026년 11월")
   * @returns {{year: number, month: number}}
   */
  function getPageYearMonth() {
    const selectors = [
      ".work-hour-main__header .title",
      ".work-hour-now-summary__now-title",
      ".work-hour-month-summary__panel-title"
    ];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        const m = (el.textContent || "").match(/(\d{4})\s*년\s*(\d{1,2})\s*월/);
        if (m) return { year: parseInt(m[1], 10), month: parseInt(m[2], 10) };
      }
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  }

  /**
   * 일자 셀 텍스트를 "YYYY-MM-DD (요일)" 로 맞춘다. 일자가 아니면 null.
   * @param {string} text - "2026-01-13 (화)" 또는 "11.26 (목)"
   * @param {{year: number, month: number}} ym - 화면 조회 연·월
   */
  function normalizeDate(text, ym) {
    let year, month, day;
    let m = text.match(DATE_FULL_RE);
    if (m) {
      year = parseInt(m[1], 10);
      month = parseInt(m[2], 10);
      day = parseInt(m[3], 10);
    } else {
      m = text.match(DATE_SHORT_RE);
      if (!m) return null;
      month = parseInt(m[1], 10);
      day = parseInt(m[2], 10);
      year = ym.year;
      // 조회 월과 연도 경계를 넘는 행 보정 (예: 1월 화면의 12월 행)
      if (month - ym.month > 6) year -= 1;
      else if (ym.month - month > 6) year += 1;
    }
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;

    const wdMatch = text.match(/\(([월화수목금토일])\)/);
    const weekday = wdMatch ? wdMatch[1] : WEEKDAYS[new Date(year, month - 1, day).getDay()];
    const mm = String(month).padStart(2, "0");
    const dd = String(day).padStart(2, "0");
    return `${year}-${mm}-${dd} (${weekday})`;
  }

  /** 월별 근무 내역 메인 el-table */
  function findMainTable() {
    const section = document.querySelector(".work-hour-allday");
    if (section) {
      const content = section.querySelector(".work-hour-allday__content") || section;
      const t = content.querySelector(".el-table");
      if (t) return t;
    }
    // 대안: 헤더에 "출근시간" 이 있는 첫 el-table
    for (const t of document.querySelectorAll(".el-table")) {
      const header = t.querySelector(".el-table__header-wrapper, .el-table__header");
      if (header && header.textContent.includes("출근시간")) return t;
    }
    return null;
  }

  /**
   * 헤더의 열 클래스 → 열 이름(공백 제거) 맵
   * @returns {Map<string, string>}
   */
  function buildColumnMap(table) {
    const map = new Map();
    table.querySelectorAll(".el-table__header-wrapper th, .el-table__fixed-header-wrapper th").forEach((th) => {
      if (th.closest(".el-table") !== table) return;
      const col = getColumnClass(th);
      if (!col || map.has(col)) return;
      map.set(col, (th.textContent || "").replace(/\s+/g, ""));
    });
    return map;
  }

  /** 메인 표의 데이터 행 (중첩 테이블 행 제외) */
  function getBodyRows(table) {
    let rows = Array.from(table.querySelectorAll(":scope > .el-table__body-wrapper .el-table__row"));
    if (rows.length === 0) {
      // 구버전: fixed 컬럼 영역
      rows = Array.from(table.querySelectorAll(":scope > .el-table__fixed > .el-table__fixed-body-wrapper .el-table__row"));
    }
    return rows.filter((r) => r.closest(".el-table") === table);
  }

  /**
   * 행을 {일자, 출근, 퇴근, 인정휴가, isToday} 로 읽는다. 데이터 행이 아니면 null.
   */
  function readRow(row, columnMap, ym) {
    const tds = Array.from(row.children).filter((el) => el.tagName === "TD");
    if (tds.length < 3) return null;

    const byLabel = {};
    const texts = [];
    let dateTd = null;
    tds.forEach((td) => {
      const text = getTdText(td);
      texts.push(text);
      const col = getColumnClass(td);
      const label = col ? columnMap.get(col) : null;
      if (label && !(label in byLabel)) {
        byLabel[label] = text;
        if (label === "일자") dateTd = td;
      }
    });

    let dateText, startTime, endTime, leaveStr;
    let stayStr = "", realStr = "", excludeStr = "";
    if (byLabel["일자"] !== undefined && (byLabel["출근시간"] !== undefined || byLabel["퇴근시간"] !== undefined)) {
      // 종일 연차·기타 근태 행은 출근·퇴근 칸이 하나로 합쳐져(colspan=2) 퇴근 칸이 없다.
      // 이때 위치 기반으로 넘어가면 칸이 하나씩 밀려 인정휴가를 잘못 읽으므로 이름 기준을 유지한다.
      dateText = byLabel["일자"];
      startTime = byLabel["출근시간"] || "";
      endTime = byLabel["퇴근시간"] || "";
      leaveStr = byLabel["인정휴가"] || "";
      stayStr = byLabel["체류시간"] || "";
      realStr = byLabel["실근무"] || "";
      excludeStr = byLabel["제외시간"] || "";
    } else {
      // 헤더 매핑 실패 시 위치로 찾는다.
      // 일자0 / 출근1 / 퇴근2 / 체류3 / 실근무4 / 정규근무5 / 인정근무6 / 인정휴가7 ...
      const dateIdx = texts.findIndex((t) => DATE_FULL_RE.test(t) || DATE_SHORT_RE.test(t));
      if (dateIdx < 0 || texts.length < dateIdx + 3) return null;
      dateTd = tds[dateIdx];
      dateText = texts[dateIdx];
      startTime = texts[dateIdx + 1];
      endTime = texts[dateIdx + 2];
      leaveStr = texts[dateIdx + 7] || "";
    }

    const date = normalizeDate(dateText || "", ym);
    if (!date) return null;

    return {
      date,
      startTime: extractClock(startTime),
      endTime: extractClock(endTime),
      leaveStr,
      stayStr,
      realStr,
      excludeStr,
      isToday: !!(dateTd && dateTd.classList.contains("is-today-cell"))
    };
  }

  /**
   * 테이블에서 근무시간 데이터 추출
   * @returns {{data: Array, totalOvertime: number, periodInfo: string, todayWorking: object|null}}
   */
  function extractWorkHourData() {
    const workData = [];
    let totalOvertimeMinutes = 0;
    let todayWorking = null;     // 오늘 행이 근무 중(퇴근 전)일 때

    const table = findMainTable();
    if (!table) {
      return { data: [], totalOvertime: 0, periodInfo: "", todayWorking: null };
    }

    const ym = getPageYearMonth();
    const columnMap = buildColumnMap(table);
    const infos = getBodyRows(table)
      .map((row) => readRow(row, columnMap, ym))
      .filter(Boolean);

    // 오늘 판정: 페이지가 오늘 칸(is-today-cell)을 표시하면 그것만 쓰고,
    // 표시가 없으면(구버전·다른 달 조회) PC 날짜와 같은 행을 오늘로 본다.
    // (기준시간 06:00~익일 05:59 이라 자정~06시엔 PC 날짜와 다를 수 있어 페이지 표시를 우선)
    const hasTodayCell = infos.some((i) => i.isToday);
    const now = new Date();
    const localTodayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

    infos.forEach((info) => {
      const dateStr = info.date;
      const isTodayRow = hasTodayCell ? info.isToday : dateStr.split(" ")[0] === localTodayKey;
      let startTime = info.startTime;
      let endTime = info.endTime;

      // 중복 행 스킵
      if (workData.some((d) => d.date === dateStr)) return;

      // 인정휴가: 연차 08:00, 반차 04:00, 반반차 02:00 등. 없으면 빈칸/"00:00".
      const leaveMinutes = WorkTimeCalculator.parseDurationToMinutes(info.leaveStr);

      const { weekday, isWeekend } = WorkTimeCalculator.parseWeekday(dateStr);

      // 출근은 유효한 시각인데 퇴근이 유효한 시각이 아니면 = 근무 중 (퇴근 미입력)
      // 퇴근 칸이 "[근무중]", 빈칸, "--:--" 무엇이든 출근만 찍혔으면 근무중으로 본다.
      const startIsTime = WorkTimeCalculator.parseTimeToMinutes(startTime) !== null;
      const endIsTime = WorkTimeCalculator.parseTimeToMinutes(endTime) !== null;
      const isWorkingRow = startIsTime && !endIsTime;

      // 오늘 행이면 근무 중, 지난 날이면 퇴근 기록 누락
      // (지난 날을 오늘 근무 중으로 잘못 잡지 않도록 오늘 행만 todayWorking 후보로 쓴다)
      const missingEnd = isWorkingRow && !isTodayRow;
      if (isWorkingRow && isTodayRow && !todayWorking) {
        todayWorking = {
          date: dateStr,
          startTime: startTime,
          endTime: "",
          isWorking: true
        };
      }

      // 시간 형식 정리
      if (!startIsTime) startTime = "-";
      if (!endIsTime) endTime = "-";

      // 근무시간 = (퇴근 - 출근 - 점심)을 직접 계산한 뒤 인정휴가 시간을 더한다.
      // 페이지의 '인정근무' 컬럼은 사용하지 않는다.
      // 종일 연차처럼 출퇴근이 없는 날도 휴가분(예: 8h)이 근무시간이 된다.
      // 근무 중(퇴근 미입력)인 행은 출근~현재로 popup에서 실시간 계산하므로 여기선 0.
      // 퇴근 기록 누락 행도 퇴근 시각이 없으므로 0 (합계에서 빠짐, popup 이 "퇴근 누락" 표시).
      const attendMinutes = isWorkingRow
        ? 0
        : WorkTimeCalculator.calculateWorkMinutes(startTime, endTime);
      // 출장처럼 인정휴가 시간이 출퇴근 구간과 겹치는 날은 그대로 더하면 이중 계산이 된다.
      // 겹친 시간 = 체류시간 - 실근무 - 제외시간 (반차는 겹치지 않아 0).
      let overlapMinutes = 0;
      if (leaveMinutes > 0 && attendMinutes > 0 && info.stayStr && info.realStr) {
        const stay = WorkTimeCalculator.parseDurationToMinutes(info.stayStr);
        const real = WorkTimeCalculator.parseDurationToMinutes(info.realStr);
        const exclude = WorkTimeCalculator.parseDurationToMinutes(info.excludeStr);
        overlapMinutes = Math.min(leaveMinutes, Math.max(0, stay - real - exclude));
      }
      const workMinutes = attendMinutes + leaveMinutes - overlapMinutes;
      const hasLeave = leaveMinutes > 0;

      // 초과근무 계산
      let overtime = 0;
      if (!isWeekend && workMinutes > 0) {
        overtime = WorkTimeCalculator.calculateOvertime(workMinutes, isWeekend);
        totalOvertimeMinutes += overtime;
      }

      workData.push({
        date: dateStr,
        weekday: weekday,
        isWeekend: isWeekend,
        startTime: startTime,
        endTime: endTime,
        leaveMinutes: leaveMinutes,
        hasLeave: hasLeave,
        workMinutes: workMinutes,
        workTime: workMinutes > 0 ? WorkTimeCalculator.minutesToString(workMinutes) : "-",
        overtime: (!isWeekend && workMinutes > 0) ? WorkTimeCalculator.minutesToString(overtime) : "-",
        overtimeMinutes: overtime,
        missingEnd: missingEnd
      });
    });

    // 날짜 기준 정렬 (페이지는 최신순)
    workData.sort((a, b) => a.date.localeCompare(b.date));

    // 조회 기간 정보
    let periodInfo = "";
    if (workData.length > 0) {
      const firstDate = workData[0].date.split(" ")[0];
      const lastDate = workData[workData.length - 1].date.split(" ")[0];
      periodInfo = `${firstDate} ~ ${lastDate}`;
    }

    return {
      data: workData,
      totalOvertime: totalOvertimeMinutes,
      periodInfo: periodInfo,
      todayWorking: todayWorking
    };
  }

  // 메시지 리스너: popup에서 데이터 요청 시 응답
  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request.action === "extractWorkHours") {
      const result = extractWorkHourData();
      sendResponse(result);
    }
    return true; // 비동기 응답을 위해 true 반환
  });

  // 페이지 로드 시 데이터 준비 상태 알림
  console.log("[Jiran Work Hours] Content script loaded");
})();
