/**
 * Popup Script - 근무시간 데이터 표시
 */

document.addEventListener("DOMContentLoaded", () => {
  const loadingEl = document.getElementById("loading");
  const contentEl = document.getElementById("content");
  const errorMsgEl = document.getElementById("errorMsg");
  const notOnPageEl = document.getElementById("notOnPage");
  const refreshBtn = document.getElementById("refreshBtn");
  const calendarGrid = document.getElementById("calendarGrid");
  const calMonthLabel = document.getElementById("calMonthLabel");
  const prevMonthBtn = document.getElementById("prevMonthBtn");
  const nextMonthBtn = document.getElementById("nextMonthBtn");
  const totalOvertimeEl = document.getElementById("totalOvertime");
  const totalOvertimeNowItem = document.getElementById("totalOvertimeNowItem");
  const totalOvertimeNowEl = document.getElementById("totalOvertimeNow");
  const expectedEndItem = document.getElementById("expectedEndItem");
  const expectedEndEl = document.getElementById("expectedEnd");
  const remainTimeItem = document.getElementById("remainTimeItem");
  const remainTimeEl = document.getElementById("remainTime");
  const todayPanel = document.getElementById("todayPanel");
  const shortageTipEl = document.getElementById("shortageTip");
  const expectedEndSubEl = document.getElementById("expectedEndSub");
  const remainTimeSubEl = document.getElementById("remainTimeSub");
  const progressFillEl = document.getElementById("progressFill");
  const progressInfoEl = document.getElementById("progressInfo");
  const periodInfoEl = document.getElementById("periodInfo");
  const settingsBtn = document.getElementById("settingsBtn");
  const settingsModal = document.getElementById("settingsModal");
  const cycleStepsEl = document.getElementById("cycleSteps");
  const patternStatusEl = document.getElementById("patternStatus");
  const patternDescEl = document.getElementById("patternDesc");
  const patternApplyBtn = document.getElementById("patternApply");
  const patternClearBtn = document.getElementById("patternClear");
  const settingsCloseBtn = document.getElementById("settingsClose");

  // 컨텍스트 메뉴 / 모달
  const dayMenu = document.getElementById("dayMenu");
  const dayMenuTitle = document.getElementById("dayMenuTitle");
  const editModal = document.getElementById("editModal");
  const modalTitle = document.getElementById("modalTitle");
  const modalWork = document.getElementById("modalWork");
  const modalLeave = document.getElementById("modalLeave");
  const modalStart = document.getElementById("modalStart");
  const modalEnd = document.getElementById("modalEnd");
  const modalLeaveInput = document.getElementById("modalLeaveInput");
  const modalCancel = document.getElementById("modalCancel");
  const modalSave = document.getElementById("modalSave");

  // 현재 메뉴/모달이 대상으로 하는 날짜 키 ("YYYY-MM-DD")
  let activeDateKey = null;
  // 현재 모달 모드: "work" | "leave"
  let modalMode = null;

  // Raw data storage for filtering
  let rawData = null;
  let rawTodayWorking = null;

  // 달력에 표시 중인 월 (해당 월의 1일 Date). 필터 적용 시 데이터 기준으로 재설정됨.
  let calViewMonth = null;
  // 현재 화면에 그려진(필터된) 날짜별 데이터 맵: "YYYY-MM-DD" -> row
  let calDataMap = new Map();
  // 현재 필터 범위 (범위 밖 날짜를 흐리게 표시하기 위함)
  let calFilterStart = null;
  let calFilterEnd = null;

  // 날짜별 수동 오버라이드. "YYYY-MM-DD" -> { holiday?, workMinutes?, leaveMinutes? }
  // chrome.storage.local 에 영구 저장.
  const OVERRIDE_STORAGE_KEY = "dayOverrides";
  const HOLIDAY_STORAGE_KEY = "manualHolidays"; // 구버전 호환(마이그레이션용)
  // 오버라이드 구조: { holiday?, workMinutes?, leaveMinutes?, excluded?, inquiry? }
  // inquiry: true 면 문의대응, "no" 면 문의대응 X, "off" 면 순환 패턴 날짜를 이 날만 끔.
  //   달력에 배지만 표시 (계산 영향 없음)
  // excluded: true 면 그 날짜를 합계/진행도 계산에서 제외 (달력엔 그대로 표시)
  let dayOverrides = {};

  // 문의대응 순환 패턴: 주마다 금 → 목 → (쉼) → 수 → 화 → 월 을 반복 (6주 주기).
  // { weekMonday: "YYYY-MM-DD", pos: 0~5 } = 그 주(월요일 기준)가 주기의 몇 번째 차례인지.
  //   설정 창에서 "이번 주 문의대응"을 고르면 이번 주 월요일 + 고른 차례로 저장한다.
  // 날짜별 inquiry 값이 있으면 그것이 패턴보다 우선한다.
  const INQUIRY_PATTERN_KEY = "inquiryPattern";
  const INQUIRY_CYCLE = [5, 4, null, 3, 2, 1]; // 요일 번호(월=1 … 금=5), null = 쉬는 주
  let inquiryPattern = null;

  /**
   * 수동 오버라이드를 storage에서 로드 (+ 구버전 공휴일 목록 마이그레이션)
   */
  async function loadOverrides() {
    try {
      const result = await chrome.storage.local.get([OVERRIDE_STORAGE_KEY, HOLIDAY_STORAGE_KEY, INQUIRY_PATTERN_KEY]);
      const ov = result[OVERRIDE_STORAGE_KEY];
      if (ov && typeof ov === "object") {
        dayOverrides = ov;
      }
      const pat = result[INQUIRY_PATTERN_KEY];
      const isKey = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
      if (pat && isKey(pat.weekMonday) && Number.isInteger(pat.pos) &&
          pat.pos >= 0 && pat.pos < INQUIRY_CYCLE.length) {
        inquiryPattern = pat;
      } else if (pat && isKey(pat.anchor)) {
        // 이전 형식 { anchor } → { weekMonday, pos } 로 바꿔 저장
        const a = parseDateFromRow(pat.anchor);
        const pos = INQUIRY_CYCLE.indexOf(a.getDay());
        if (pos >= 0) {
          inquiryPattern = { weekMonday: toDateKey(mondayOf(a)), pos };
          await chrome.storage.local.set({ [INQUIRY_PATTERN_KEY]: inquiryPattern });
        }
      }
      // 구버전 공휴일 배열이 있으면 오버라이드로 병합
      const legacy = result[HOLIDAY_STORAGE_KEY];
      if (Array.isArray(legacy) && legacy.length > 0) {
        legacy.forEach((key) => {
          if (!dayOverrides[key]) dayOverrides[key] = {};
          dayOverrides[key].holiday = true;
        });
        await chrome.storage.local.remove(HOLIDAY_STORAGE_KEY);
        await saveOverrides();
      }
    } catch (error) {
      console.error("Failed to load overrides:", error);
    }
  }

  /**
   * 수동 오버라이드를 storage에 저장
   */
  async function saveOverrides() {
    try {
      await chrome.storage.local.set({ [OVERRIDE_STORAGE_KEY]: dayOverrides });
    } catch (error) {
      console.error("Failed to save overrides:", error);
    }
  }


  /**
   * 특정 날짜의 오버라이드 객체 반환 (없으면 빈 객체)
   */
  function getOverride(dateKey) {
    return dayOverrides[dateKey] || {};
  }

  /**
   * 오버라이드 값을 설정(merge)하거나, 값이 undefined면 해당 키 제거.
   * 결과적으로 빈 객체가 되면 날짜 항목 자체를 삭제한다.
   */
  async function setOverride(dateKey, patch) {
    const cur = { ...getOverride(dateKey) };
    Object.keys(patch).forEach((k) => {
      if (patch[k] === undefined || patch[k] === null) {
        delete cur[k];
      } else {
        cur[k] = patch[k];
      }
    });
    if (Object.keys(cur).length === 0) {
      delete dayOverrides[dateKey];
    } else {
      dayOverrides[dateKey] = cur;
    }
    await saveOverrides();
    reapplyCurrentFilter();
  }

  /**
   * 문의대응 순환 패턴 저장(null 이면 해제) 후 다시 그림
   */
  async function setInquiryPattern(pattern) {
    inquiryPattern = pattern;
    // "이 날만 순환 끄기"(inquiry: "off") 는 이전 순환 기준으로 넣은 값이라,
    // 순환을 새로 적용하거나 해제하면 모두 지운다. (남겨 두면 새 순환 날짜를 가려
    // 다음 달 이후가 비어 보이는 문제가 있었음) 직접 지정 "문"/"X" 는 그대로 둔다.
    let removed = false;
    Object.keys(dayOverrides).forEach((key) => {
      if (dayOverrides[key].inquiry === "off") {
        delete dayOverrides[key].inquiry;
        if (Object.keys(dayOverrides[key]).length === 0) delete dayOverrides[key];
        removed = true;
      }
    });
    try {
      if (removed) await saveOverrides();
      if (pattern) {
        await chrome.storage.local.set({ [INQUIRY_PATTERN_KEY]: pattern });
      } else {
        await chrome.storage.local.remove(INQUIRY_PATTERN_KEY);
      }
    } catch (error) {
      console.error("Failed to save inquiry pattern:", error);
    }
    reapplyCurrentFilter();
  }

  // ===== 설정 창 (⚙) =====

  const WD_NAMES = ["일", "월", "화", "수", "목", "금", "토"];

  /** 기록 수는 새로고침 버튼 툴팁으로 보여준다 (머리줄 공간 확보) */
  function setRowCount(n) {
    refreshBtn.title = `새로고침 (${n}개 기록)`;
  }

  /** Date → "YYYY-MM-DD" */
  function toDateKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  // 설정 창에서 고른 이번 주 차례 (0~5, 아직 안 골랐으면 null)
  let selectedPos = null;

  /** 차례 이름 (금, 목, 쉼 …) */
  function cycleLabel(pos) {
    const wd = INQUIRY_CYCLE[pos];
    return wd === null ? "쉼" : WD_NAMES[wd];
  }

  /**
   * 순서 칩(금 목 쉼 수 화 월)을 버튼으로 그린다. 고른 칩 = 이번 주 차례.
   */
  function renderCycleSteps() {
    cycleStepsEl.textContent = "";
    INQUIRY_CYCLE.forEach((wd, i) => {
      if (i > 0) {
        const arrow = document.createElement("span");
        arrow.className = "cycle-arrow";
        arrow.textContent = "→";
        cycleStepsEl.appendChild(arrow);
      }
      const step = document.createElement("button");
      step.type = "button";
      step.className = "cycle-step" + (wd === null ? " rest" : "") + (i === selectedPos ? " current" : "");
      step.textContent = cycleLabel(i);
      step.title = wd === null ? "이번 주는 문의대응 쉬는 주" : `이번 주 문의대응은 ${WD_NAMES[wd]}요일`;
      step.addEventListener("click", () => {
        selectedPos = i;
        updatePatternPreview();
      });
      cycleStepsEl.appendChild(step);
    });
  }

  /** 고른 차례에 따라 안내 문구·칩·적용 버튼 상태 갱신 */
  function updatePatternPreview() {
    renderCycleSteps();
    patternApplyBtn.disabled = selectedPos === null;

    const nowPos = patternWeekPos(new Date());
    let msg = inquiryPattern ? `지금 설정: 이번 주 = ${cycleLabel(nowPos)}` : "지금 설정: 없음";
    if (selectedPos === null) {
      msg += "\n위에서 이번 주 차례를 눌러 주세요.";
    } else {
      // 고른 차례로 다음 주·다다음 주 미리 보기
      const preview = { weekMonday: toDateKey(mondayOf(new Date())), pos: selectedPos };
      const next = [1, 2].map((k) => {
        const d = new Date();
        d.setDate(d.getDate() + 7 * k);
        return cycleLabel(patternWeekPos(d, preview));
      });
      msg += `\n이번 주 ${cycleLabel(selectedPos)} → 다음 주 ${next[0]} → 다다음 주 ${next[1]}`;
    }
    patternStatusEl.textContent = msg;
    patternClearBtn.classList.toggle("hidden", !inquiryPattern);
  }

  function openSettings() {
    closeDayMenu();
    // 기준은 항상 오늘이 속한 주 (월~일)
    const today = new Date();
    const mon = mondayOf(today);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    const md = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
    patternDescEl.textContent =
      `오늘(${md(today)} ${WD_NAMES[today.getDay()]})이 있는 이번 주(${md(mon)}~${md(sun)})의 문의대응 차례를 고르세요. ` +
      "이 주를 기준으로 앞뒤 주가 금 → 목 → 쉼 → 수 → 화 → 월 순서로 채워집니다.";
    selectedPos = inquiryPattern ? patternWeekPos(new Date()) : null;
    updatePatternPreview();
    settingsModal.classList.remove("hidden");
  }

  function closeSettings() {
    settingsModal.classList.add("hidden");
  }

  /**
   * 특정 날짜의 모든 수동 수정 제거
   */
  async function clearOverride(dateKey) {
    delete dayOverrides[dateKey];
    await saveOverrides();
    reapplyCurrentFilter();
  }

  /**
   * 현재 보고 있는 달력 월(calViewMonth) 기준으로 그 달을 조회/집계한다.
   */
  function reapplyCurrentFilter() {
    if (!rawData || rawData.length === 0) return;
    if (!calViewMonth) {
      // 표시 월이 아직 없으면 데이터의 최근 월로 잡는다.
      calViewMonth = latestDataMonth() || new Date();
    }
    renderMonth();
  }

  /**
   * 데이터에서 가장 최근 날짜가 속한 월의 1일 Date 반환 (없으면 null)
   */
  function latestDataMonth() {
    if (!rawData || rawData.length === 0) return null;
    const sorted = rawData
      .map((d) => parseDateFromRow(d.date))
      .sort((a, b) => a - b);
    const latest = sorted[sorted.length - 1];
    return new Date(latest.getFullYear(), latest.getMonth(), 1);
  }

  /**
   * 해당 날짜가 (수동 지정) 공휴일인지
   * @param {string} dateStr - "YYYY-MM-DD" 또는 "YYYY-MM-DD (요일)"
   */
  function isHoliday(dateStr) {
    return getOverride(dateStr.split(" ")[0]).holiday === true;
  }

  /**
   * 원본 row에 수동 오버라이드(근무시간/휴가)를 적용한 새 row 반환.
   * workMinutes/overtimeMinutes/hasLeave/leaveMinutes 를 재계산한다.
   */
  function applyOverrideToRow(row) {
    const key = row.date.split(" ")[0];
    const ov = getOverride(key);
    if (ov.workMinutes === undefined && ov.leaveMinutes === undefined) {
      return row;
    }
    const merged = { ...row };
    if (ov.leaveMinutes !== undefined) {
      merged.leaveMinutes = ov.leaveMinutes;
      merged.hasLeave = ov.leaveMinutes > 0;
    }
    if (ov.workMinutes !== undefined) {
      // 근무시간을 직접 지정한 경우: 출퇴근분을 덮어쓰고 휴가분을 더한다.
      merged.workMinutes = ov.workMinutes + (merged.leaveMinutes || 0);
    } else if (ov.leaveMinutes !== undefined) {
      // 휴가만 바꾼 경우: 원본 출퇴근분(원래 workMinutes - 원래 leaveMinutes)에 새 휴가분을 더한다.
      const attend = (row.workMinutes || 0) - (row.leaveMinutes || 0);
      merged.workMinutes = attend + ov.leaveMinutes;
    }
    // 초과/부족 재계산 (평일 & 공휴일 아님 & 근무>0)
    if (!merged.isWeekend && !isHoliday(key) && merged.workMinutes > 0) {
      merged.overtimeMinutes = merged.workMinutes - 480;
    } else {
      merged.overtimeMinutes = 0;
    }
    return merged;
  }

  /**
   * 퇴근 미입력인 오늘 데이터(rawTodayWorking)를 달력용 row로 변환.
   * 출근 ~ 현재 시각으로 근무시간을 실시간 계산한다. 근무 중이 아니면 null.
   */
  function buildTodayRow() {
    if (!rawTodayWorking || !rawTodayWorking.isWorking) return null;

    const dateKey = rawTodayWorking.date.split(" ")[0];
    const { weekday, isWeekend } = WorkTimeCalculator.parseWeekday(rawTodayWorking.date);
    const currentTime = WorkTimeCalculator.getCurrentTimeStr();
    const attendMinutes = WorkTimeCalculator.calculateWorkMinutes(
      rawTodayWorking.startTime,
      currentTime
    );

    // 오늘 날짜에 수동 입력된 휴가시간이 있으면 출근~현재 근무분에 더한다.
    const ov = getOverride(dateKey);
    const leaveMinutes = ov.leaveMinutes !== undefined ? ov.leaveMinutes : 0;
    const workMinutes = attendMinutes + leaveMinutes;

    let overtimeMinutes = 0;
    if (!isWeekend && !isHoliday(dateKey) && workMinutes > 0) {
      overtimeMinutes = workMinutes - 480;
    }

    return {
      date: rawTodayWorking.date,
      weekday,
      isWeekend,
      startTime: rawTodayWorking.startTime,
      endTime: currentTime,
      leaveMinutes,
      hasLeave: leaveMinutes > 0,
      workMinutes,
      overtimeMinutes,
      isWorking: true // 달력에서 "근무 중"으로 구분
    };
  }

  // ===== 날짜 옵션 메뉴 / 입력 모달 =====

  /**
   * 날짜 옵션 메뉴 열기
   * @param {string} dateKey - "YYYY-MM-DD"
   * @param {number} x - 화면 X (clientX)
   * @param {number} y - 화면 Y (clientY)
   */
  function openDayMenu(dateKey, x, y) {
    activeDateKey = dateKey;
    const ov = getOverride(dateKey);

    dayMenuTitle.textContent = dateKey;

    // 공휴일 지정/해제 항목은 현재 상태에 따라 하나만 보여준다.
    const holidayOn = dayMenu.querySelector('[data-act="holiday-on"]');
    const holidayOff = dayMenu.querySelector('[data-act="holiday-off"]');
    if (ov.holiday) {
      holidayOn.classList.add("hidden");
      holidayOff.classList.remove("hidden");
    } else {
      holidayOn.classList.remove("hidden");
      holidayOff.classList.add("hidden");
    }

    // 문의대응 / 문의대응 X / 해제: 현재 상태(지정값 또는 순환 패턴)가 아닌 항목만 보여준다.
    // (표시 전용, 계산 영향 없음)
    const inquiryState = getEffectiveInquiry(dateKey);
    // 순환 날짜는 "직접 지정"으로 바꿀 수 있게 지정 항목을 보여준다.
    dayMenu.querySelector('[data-act="inquiry-on"]').classList.toggle("hidden", inquiryState === "yes");
    dayMenu.querySelector('[data-act="inquiry-no"]').classList.toggle("hidden", inquiryState === "no");
    const offBtn = dayMenu.querySelector('[data-act="inquiry-off"]');
    offBtn.classList.toggle("hidden", !inquiryState);
    // 순환 날짜에서는 "이 날만 끄기"라는 뜻이 드러나게 문구를 바꾼다.
    offBtn.textContent = inquiryState === "pattern" ? "⚪ 이 날만 순환 끄기" : "⚪ 문의대응 표시 해제";


    // (합계 제외/포함 메뉴 항목은 현재 숨김 처리. 추후 필요 시 복구)

    // 초기화 항목: 오버라이드가 있을 때만 활성
    const resetBtn = dayMenu.querySelector('[data-act="reset"]');
    const hasOverride = Object.keys(ov).length > 0;
    resetBtn.classList.toggle("disabled", !hasOverride);

    // 위치 잡기 (화면 밖으로 나가지 않게 보정)
    dayMenu.classList.remove("hidden");
    const mw = dayMenu.offsetWidth;
    const mh = dayMenu.offsetHeight;
    let px = x;
    let py = y;
    if (px + mw > window.innerWidth) px = window.innerWidth - mw - 4;
    if (py + mh > window.innerHeight) py = window.innerHeight - mh - 4;
    dayMenu.style.left = Math.max(4, px) + "px";
    dayMenu.style.top = Math.max(4, py) + "px";
  }

  function closeDayMenu() {
    dayMenu.classList.add("hidden");
  }

  /**
   * 메뉴 항목 클릭 처리
   */
  function handleMenuAction(act) {
    if (!activeDateKey) return;
    switch (act) {
      case "holiday-on":
        setOverride(activeDateKey, { holiday: true });
        closeDayMenu();
        break;
      case "holiday-off":
        setOverride(activeDateKey, { holiday: undefined });
        closeDayMenu();
        break;
      case "inquiry-on":
        // 직접 지정 (순환 날짜여도 진한 "문"으로 바뀐다)
        setOverride(activeDateKey, { inquiry: true });
        closeDayMenu();
        break;
      case "inquiry-no":
        setOverride(activeDateKey, { inquiry: "no" });
        closeDayMenu();
        break;
      case "inquiry-off":
        // 순환 패턴 날짜는 "off" 로 이 날만 끄고, 아니면 지정값 제거
        setOverride(activeDateKey, { inquiry: isPatternInquiryDay(activeDateKey) ? "off" : undefined });
        closeDayMenu();
        break;
      case "edit-work":
        closeDayMenu();
        openWorkModal(activeDateKey);
        break;
      case "edit-leave":
        closeDayMenu();
        openLeaveModal(activeDateKey);
        break;
      case "exclude-on":
        setOverride(activeDateKey, { excluded: true });
        closeDayMenu();
        break;
      case "exclude-off":
        setOverride(activeDateKey, { excluded: undefined });
        closeDayMenu();
        break;
      case "reset":
        clearOverride(activeDateKey);
        closeDayMenu();
        break;
    }
  }

  /**
   * 분 → "HH:MM" (time input value용)
   */
  function minutesToTimeValue(min) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }

  /**
   * 근무시간(출퇴근) 입력 모달 열기
   */
  function openWorkModal(dateKey) {
    modalMode = "work";
    modalTitle.textContent = `근무시간 입력 · ${dateKey}`;
    modalWork.classList.remove("hidden");
    modalLeave.classList.add("hidden");

    // 기존 값 채우기: 해당 날짜 row 의 출퇴근 (오버라이드 미반영 원본)
    const row = rawData && rawData.find((r) => r.date.split(" ")[0] === dateKey);
    modalStart.value = row && WorkTimeCalculator.parseTimeToMinutes(row.startTime) !== null
      ? row.startTime
      : "09:00";
    modalEnd.value = row && WorkTimeCalculator.parseTimeToMinutes(row.endTime) !== null
      ? row.endTime
      : "18:00";

    editModal.classList.remove("hidden");
  }

  /**
   * 휴가시간 입력 모달 열기
   */
  function openLeaveModal(dateKey) {
    modalMode = "leave";
    modalTitle.textContent = `휴가시간 입력 · ${dateKey}`;
    modalWork.classList.add("hidden");
    modalLeave.classList.remove("hidden");

    const ov = getOverride(dateKey);
    const row = rawData && rawData.find((r) => r.date.split(" ")[0] === dateKey);
    const cur = ov.leaveMinutes !== undefined
      ? ov.leaveMinutes
      : (row ? row.leaveMinutes || 0 : 0);
    modalLeaveInput.value = cur > 0 ? minutesToTimeValue(cur) : "";

    editModal.classList.remove("hidden");
  }

  function closeModal() {
    editModal.classList.add("hidden");
    modalMode = null;
  }

  /**
   * 모달 저장 처리
   */
  function saveModal() {
    if (!activeDateKey) return;

    if (modalMode === "work") {
      const s = modalStart.value;
      const e = modalEnd.value;
      if (!s || !e) { closeModal(); return; }
      // 출퇴근 → 순근무분(점심 제외). 휴가분은 applyOverrideToRow가 더함.
      const workMin = WorkTimeCalculator.calculateWorkMinutes(s, e);
      setOverride(activeDateKey, { workMinutes: workMin });
    } else if (modalMode === "leave") {
      const raw = (modalLeaveInput.value || "").trim();
      const leaveMin = raw === "" ? 0 : WorkTimeCalculator.parseDurationToMinutes(raw);
      setOverride(activeDateKey, { leaveMinutes: leaveMin });
    }
    closeModal();
  }

  /**
   * 현재 탭이 근무시간 페이지인지 확인
   */
  async function checkCurrentTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url) {
      return { isValid: false, tab: null };
    }
    const isValid = tab.url.includes("jiran.groupware.pro/ess/myWorkHour");
    return { isValid, tab };
  }

  /**
   * Content script에서 데이터 가져오기
   */
  async function fetchWorkHourData(tab) {
    try {
      const response = await chrome.tabs.sendMessage(tab.id, { action: "extractWorkHours" });
      return response;
    } catch (error) {
      // Content script가 로드되지 않은 경우 직접 주입
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["utils/calculator.js", "content/content.js"]
      });
      // 재시도
      return await chrome.tabs.sendMessage(tab.id, { action: "extractWorkHours" });
    }
  }

  /**
   * 필터된 데이터를 달력 렌더링용 맵/범위로 준비하고 표시 월을 설정
   * @param {Array} data - 필터된 일별 데이터
   * @param {Date} filterStart - 필터 시작일 (없으면 null)
   * @param {Date} filterEnd - 필터 종료일 (없으면 null)
   */
  function prepareCalendar(data, filterStart, filterEnd) {
    calDataMap = new Map();
    data.forEach((row) => {
      const key = row.date.split(" ")[0]; // "YYYY-MM-DD"
      calDataMap.set(key, row);
    });

    calFilterStart = filterStart || null;
    calFilterEnd = filterEnd || null;

    // 표시 월(calViewMonth)은 renderMonth에서 이미 정해져 있다. 없으면 보정만.
    if (!calViewMonth) {
      const anchor = filterEnd || (data.length > 0 ? parseDateFromRow(data[data.length - 1].date) : new Date());
      calViewMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    }

    renderCalendar();
  }

  /**
   * 달력 그리드 렌더링 (calViewMonth 기준)
   */
  function renderCalendar() {
    if (!calViewMonth) return;

    const year = calViewMonth.getFullYear();
    const month = calViewMonth.getMonth(); // 0-based

    calMonthLabel.textContent = `${year}년 ${month + 1}월`;

    calendarGrid.innerHTML = "";

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startWeekday = firstDay.getDay(); // 0=일 ~ 6=토

    // 앞쪽 칸: 이전 달 마지막 날짜들 (흐리게, 합계 제외)
    for (let i = startWeekday; i > 0; i--) {
      calendarGrid.appendChild(createOtherMonthCell(new Date(year, month, 1 - i)));
    }

    // 주별 누적 (근무분/초과분)
    let weekWork = 0;
    let weekOvertime = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const dateObj = new Date(year, month, day);
      const monthStr = String(month + 1).padStart(2, "0");
      const dayStr = String(day).padStart(2, "0");
      const key = `${year}-${monthStr}-${dayStr}`;
      const weekday = dateObj.getDay();

      const holiday = getOverride(key).holiday === true;

      const cell = document.createElement("div");
      cell.className = "cal-cell";
      if (weekday === 0) cell.classList.add("sun");
      if (weekday === 6) cell.classList.add("sat");

      // 날짜 클릭 시 옵션 메뉴 (날짜 키를 data 속성으로 전달)
      cell.dataset.dateKey = key;
      cell.title = "클릭하여 옵션 메뉴 (공휴일/문의대응/근무/휴가)";

      // 필터 범위 밖이면 흐리게
      const inRange =
        (!calFilterStart || dateObj >= calFilterStart) &&
        (!calFilterEnd || dateObj <= calFilterEnd);
      if (!inRange) cell.classList.add("out-of-range");

      const row = calDataMap.get(key);
      const isToday = row && row.isWorking === true; // 퇴근 미입력, 실시간 오늘
      // 근무/휴가 수동 수정 여부 (공휴일만 지정한 경우는 제외)
      const ov = getOverride(key);
      const isEdited = ov.workMinutes !== undefined || ov.leaveMinutes !== undefined;

      // 합계 제외된 날짜는 취소선으로 표시
      if (ov.excluded) cell.classList.add("is-excluded");

      // 강조 우선순위: 공휴일(빨강) > 오늘 근무중(초록) > 수동수정(노랑) > 휴가(보라)
      if (holiday) {
        cell.classList.add("is-holiday");
      } else if (isToday) {
        cell.classList.add("is-today");
      } else if (isEdited) {
        cell.classList.add("is-edited");
      } else if (row && row.hasLeave) {
        cell.classList.add("has-leave");
      }

      const dayNumEl = document.createElement("div");
      dayNumEl.className = "cal-day-num";
      dayNumEl.textContent = String(day);
      cell.appendChild(dayNumEl);

      appendInquiryBadge(cell, key);

      // 퇴근 기록 누락: 지난 날 중 출근만 있고 퇴근이 없는 날.
      // 근무시간을 직접 입력했거나 공휴일로 지정했으면 처리된 것으로 보고 표시하지 않는다.
      const missingEnd = row && row.missingEnd && !isEdited && !holiday;
      if (missingEnd) {
        cell.classList.add("is-missing");
        cell.title = "퇴근 기록 없음: 이 날은 합계에서 빠져 있어요.\n" +
          "그룹웨어에서 수정 요청하거나, 클릭 → 근무시간 직접 입력으로 넣을 수 있어요.";
        const mBadge = document.createElement("span");
        mBadge.className = "cal-missing-badge";
        mBadge.textContent = "!";
        cell.appendChild(mBadge);

        const startEl = document.createElement("div");
        startEl.className = "cal-work";
        startEl.textContent = `${row.startTime}~`;
        cell.appendChild(startEl);
        const mEl = document.createElement("div");
        mEl.className = "cal-missing-label";
        mEl.textContent = "퇴근 누락";
        cell.appendChild(mEl);
      }

      if (holiday) {
        // 공휴일 라벨 표시 (근무/초과 표시는 생략)
        const hEl = document.createElement("div");
        hEl.className = "cal-holiday-label";
        hEl.textContent = "공휴일";
        cell.appendChild(hEl);
        // 공휴일에도 실제 근무했다면 근무시간은 참고로 표시
        if (row && row.workMinutes > 0) {
          const workEl = document.createElement("div");
          workEl.className = "cal-work";
          workEl.textContent = WorkTimeCalculator.minutesToString(row.workMinutes);
          cell.appendChild(workEl);
        }
      } else if (row && row.workMinutes > 0) {
        // 근무시간
        const workEl = document.createElement("div");
        workEl.className = "cal-work";
        workEl.textContent = WorkTimeCalculator.minutesToString(row.workMinutes);
        cell.appendChild(workEl);

        // 오늘(퇴근 미입력) 실시간 근무 표시
        if (row.isWorking) {
          const liveEl = document.createElement("div");
          liveEl.className = "cal-live-label";
          liveEl.textContent = "근무중";
          cell.appendChild(liveEl);
        }

        // 초과/부족 (주말은 표시 안 함)
        if (!row.isWeekend) {
          const otEl = document.createElement("div");
          const cls = getOvertimeClass(row.overtimeMinutes, row.isWeekend);
          otEl.className = "cal-overtime" + (cls ? " " + cls : "");
          otEl.textContent = formatCalOvertime(row.overtimeMinutes);
          cell.appendChild(otEl);
        }

        // 인정휴가 시간 표시 (보라색)
        if (row.hasLeave) {
          const leaveEl = document.createElement("div");
          leaveEl.className = "cal-leave";
          leaveEl.textContent = "휴가 " + WorkTimeCalculator.minutesToString(row.leaveMinutes);
          cell.appendChild(leaveEl);
        }
      }

      calendarGrid.appendChild(cell);

      // 주 누적: 합계 규칙과 동일하게 (주말/공휴일/제외 날짜는 제외)
      if (row && !row.isWeekend && !holiday && !ov.excluded && row.workMinutes > 0) {
        weekWork += row.workMinutes;
        weekOvertime += row.overtimeMinutes || 0;
      }

      // 그 달의 마지막 날이 토요일이 아니면 다음 달 첫 날짜들로 그 주를 채운다.
      if (day === daysInMonth && weekday !== 6) {
        for (let i = 1; i <= 6 - weekday; i++) {
          calendarGrid.appendChild(createOtherMonthCell(new Date(year, month + 1, i)));
        }
      }

      // 주 경계(토요일) 또는 그 달의 마지막 날이면 주합계 칸 삽입
      if (weekday === 6 || day === daysInMonth) {
        appendWeekSumCell(weekWork, weekOvertime, dateObj);
        weekWork = 0;
        weekOvertime = 0;
      }
    }
  }

  /** 날짜가 속한 주의 월요일 (00:00) */
  function mondayOf(date) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
  }

  /**
   * 순환 패턴에서 그 날짜가 속한 주의 위치 (0~5). 패턴이 없거나 기준 요일이 주기에 없으면 null.
   */
  function patternWeekPos(dateObj, pattern = inquiryPattern) {
    if (!pattern) return null;
    const base = parseDateFromRow(pattern.weekMonday);
    const weeks = Math.round((mondayOf(dateObj) - mondayOf(base)) / (7 * 24 * 60 * 60 * 1000));
    const n = INQUIRY_CYCLE.length;
    return (((pattern.pos + weeks) % n) + n) % n;
  }

  /** 순환 패턴상 그 날짜가 문의대응 날인지 */
  function isPatternInquiryDay(dateKey) {
    const d = parseDateFromRow(dateKey);
    const pos = patternWeekPos(d);
    return pos !== null && INQUIRY_CYCLE[pos] === d.getDay();
  }

  /** 순환 패턴상 그 날짜가 속한 주가 쉬는 주인지 */
  function isPatternSkipWeek(dateObj) {
    const pos = patternWeekPos(dateObj);
    return pos !== null && INQUIRY_CYCLE[pos] === null;
  }

  /**
   * 실제 표시할 문의대응 상태: "yes"(직접 지정) | "pattern"(순환) | "no" | null
   * 날짜별 지정값이 우선이고, 없으면 순환 패턴을 따른다.
   */
  function getEffectiveInquiry(dateKey) {
    const v = getOverride(dateKey).inquiry;
    if (v === "no") return "no";
    if (v === "off") return null;
    if (v) return "yes";
    return isPatternInquiryDay(dateKey) ? "pattern" : null;
  }

  /**
   * 문의대응 표시: 칸 오른쪽 위 작은 배지 (계산에는 영향 없음)
   * 직접 지정 = 진한 주황 "문", 순환 = 연한(회색 섞인) "문", 문의대응 X = 회색 "X"
   */
  function appendInquiryBadge(cell, dateKey) {
    const state = getEffectiveInquiry(dateKey);
    if (!state) return;
    const badge = document.createElement("span");
    if (state === "no") {
      badge.className = "cal-inquiry-badge no";
      badge.textContent = "X";
      badge.title = "문의대응 없음 (직접 지정)";
    } else if (state === "pattern") {
      badge.className = "cal-inquiry-badge pattern";
      badge.textContent = "문";
      badge.title = "문의대응 (순환)";
    } else {
      badge.className = "cal-inquiry-badge";
      badge.textContent = "문";
      badge.title = "문의대응 (직접 지정)";
    }
    cell.appendChild(badge);
  }

  /**
   * 이전/다음 달 날짜 칸. 비활성 모양(회색)으로 날짜 숫자와 공휴일·문의대응 표시만 한다.
   * 클릭하면 옵션 메뉴가 열려 그 날짜도 지정할 수 있다. 주합계에는 넣지 않는다.
   */
  function createOtherMonthCell(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    const key = `${y}-${m}-${d}`;
    const ov = getOverride(key);

    const cell = document.createElement("div");
    cell.className = "cal-cell other-month";
    if (ov.holiday) cell.classList.add("is-holiday");
    cell.dataset.dateKey = key;
    cell.title = `${key} · 클릭하여 옵션 메뉴`;

    const dayNumEl = document.createElement("div");
    dayNumEl.className = "cal-day-num";
    dayNumEl.textContent = String(dateObj.getDate());
    cell.appendChild(dayNumEl);

    appendInquiryBadge(cell, key);
    return cell;
  }

  /**
   * 주합계 칸 (8번째 열) 추가
   * @param {Date} weekDate - 그 주에 속한 날짜 (문의대응 쉬는 주 표시용)
   */
  function appendWeekSumCell(workMin, overtimeMin, weekDate) {
    const cell = document.createElement("div");
    cell.className = "cal-cell week-sum";

    // 순환 패턴상 문의대응 쉬는 주면 오른쪽 위에 회색 "쉼" 배지
    if (weekDate && isPatternSkipWeek(weekDate)) {
      const badge = document.createElement("span");
      badge.className = "cal-inquiry-badge no week-rest";
      badge.textContent = "쉼";
      badge.title = "문의대응 쉬는 주 (순환 패턴)";
      cell.appendChild(badge);
    }

    if (workMin > 0) {
      const w = document.createElement("div");
      w.className = "week-sum-work";
      w.textContent = WorkTimeCalculator.minutesToString(workMin);
      cell.appendChild(w);

      const o = document.createElement("div");
      const cls = overtimeMin > 0 ? "positive" : overtimeMin < 0 ? "negative" : "";
      o.className = "week-sum-ot" + (cls ? " " + cls : "");
      o.textContent = formatCalOvertime(overtimeMin);
      cell.appendChild(o);
    } else {
      const dash = document.createElement("div");
      dash.className = "week-sum-empty";
      dash.textContent = "-";
      cell.appendChild(dash);
    }

    calendarGrid.appendChild(cell);
  }

  /**
   * 달력 칸용 초과/부족 표기 ("+H:MM" / "-H:MM" / "0:00")
   */
  function formatCalOvertime(minutes) {
    const sign = minutes > 0 ? "+" : minutes < 0 ? "-" : "";
    return `${sign}${absMinutesToString(minutes)}`;
  }

  /**
   * 초과근무 값에 따른 CSS 클래스 반환
   */
  function getOvertimeClass(minutes, isWeekend) {
    if (isWeekend || minutes === 0) return "";
    return minutes > 0 ? "positive" : "negative";
  }

  /**
   * 분(부호 포함)을 절대값 "H:MM" 문자열로 변환
   */
  function absMinutesToString(minutes) {
    const abs = Math.abs(minutes);
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    return `${h}:${m.toString().padStart(2, "0")}`;
  }

  /**
   * 합계용 초과/부족 라벨 (0도 "정시"로 표기)
   */
  function formatTotalOvertimeLabel(minutes) {
    if (minutes === 0) return "정시";
    const label = minutes > 0 ? "초과" : "부족";
    return `${label} ${absMinutesToString(minutes)}`;
  }

  /**
   * 날짜 문자열에서 Date 객체 추출
   */
  function parseDateFromRow(dateStr) {
    // "2026-01-13 (화)" -> "2026-01-13"
    const datePart = dateStr.split(" ")[0];
    const [year, month, day] = datePart.split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  /**
   * 날짜 범위로 데이터 필터링
   */
  function filterDataByDateRange(data, start, end) {
    if (!start && !end) return data;

    return data.filter((row) => {
      const rowDate = parseDateFromRow(row.date);
      if (start && rowDate < start) return false;
      if (end && rowDate > end) return false;
      return true;
    });
  }

  /**
   * 필터링된 데이터로 합계 및 주간 데이터 재계산
   */
  function recalculateFromFilteredData(data) {
    let totalOvertime = 0;
    let totalWorkMinutes = 0;
    let weekdayCount = 0;
    data.forEach((row) => {
      // 사용자가 "합계에서 제외"로 지정한 날짜는 집계에서 뺀다 (달력엔 표시됨).
      if (getOverride(row.date.split(" ")[0]).excluded === true) return;
      // 공휴일은 주말과 동일하게 취급: 필수 근무시간/초과 집계에서 제외
      // (평일 공휴일에 쉰 날이 '부족'으로 잡히는 문제 방지)
      if (!row.isWeekend && !isHoliday(row.date) && row.workMinutes > 0) {
        totalOvertime += row.overtimeMinutes || 0;
        totalWorkMinutes += row.workMinutes || 0;
        weekdayCount++;
      }
    });

    return { totalOvertime, totalWorkMinutes, weekdayCount };
  }

  /**
   * 현재 달력 월(calViewMonth) 기준으로 그 달을 조회/집계하고 UI를 갱신한다.
   */
  function renderMonth() {
    if (!rawData || rawData.length === 0) return;
    if (!calViewMonth) calViewMonth = latestDataMonth() || new Date();

    // 해당 월의 1일 00:00 ~ 말일 23:59:59
    const y = calViewMonth.getFullYear();
    const m = calViewMonth.getMonth();
    const start = new Date(y, m, 1, 0, 0, 0, 0);
    const end = new Date(y, m + 1, 0, 23, 59, 59, 999);

    const filteredData = filterDataByDateRange(rawData, start, end).map(applyOverrideToRow);

    // 원본 데이터에 없는 날짜(미래 등)에도 수동 오버라이드(휴가/근무)가 있으면
    // 가상 row를 만들어 추가한다. (원본 행이 없으면 휴가/수동시간이 반영될 데가 없으므로)
    const wdNames = ["일", "월", "화", "수", "목", "금", "토"];
    Object.keys(dayOverrides).forEach((key) => {
      const ov = dayOverrides[key];
      if (ov.workMinutes === undefined && ov.leaveMinutes === undefined) return;
      const d = parseDateFromRow(key);
      if (d < start || d > end) return;
      if (filteredData.some((r) => r.date.split(" ")[0] === key)) return;

      const dateStr = `${key} (${wdNames[d.getDay()]})`;
      const { weekday, isWeekend } = WorkTimeCalculator.parseWeekday(dateStr);
      const leaveMinutes = ov.leaveMinutes || 0;
      const workMinutes = (ov.workMinutes || 0) + leaveMinutes;
      let overtimeMinutes = 0;
      if (!isWeekend && !isHoliday(key) && workMinutes > 0) {
        overtimeMinutes = workMinutes - 480;
      }
      filteredData.push({
        date: dateStr,
        weekday,
        isWeekend,
        startTime: "-",
        endTime: "-",
        leaveMinutes,
        hasLeave: leaveMinutes > 0,
        workMinutes,
        overtimeMinutes
      });
    });
    filteredData.sort((a, b) => a.date.localeCompare(b.date));

    // 퇴근 미입력인 오늘 데이터를 실시간 row로 합성.
    // "이전 내역" 표에 오늘이 [근무중](workMinutes 0)으로 이미 들어와 있으면 그 행을 교체한다.
    const todayRow = buildTodayRow();
    if (todayRow) {
      const todayKey = todayRow.date.split(" ")[0];
      const todayDateObj = parseDateFromRow(todayRow.date);
      const inRange =
        (!start || todayDateObj >= start) && (!end || todayDateObj <= end);
      if (inRange) {
        const existIdx = filteredData.findIndex((r) => r.date.split(" ")[0] === todayKey);
        if (existIdx >= 0) {
          filteredData[existIdx] = todayRow; // 0짜리 행을 실시간 행으로 교체
        } else {
          filteredData.push(todayRow);
          filteredData.sort((a, b) => a.date.localeCompare(b.date));
        }
      }
    }

    if (filteredData.length === 0) {
      // 오늘 8시간 기준 퇴근 예정만 표시 (이 달 부족분 정보 없음)
      updateExpectedEnd(todayRow, 0);
      periodInfoEl.textContent = "이 달 데이터 없음";
      totalOvertimeEl.textContent = "-";
      totalOvertimeEl.className = "value";
      totalOvertimeNowItem.classList.add("hidden");
      progressInfoEl.textContent = "-";
      progressFillEl.style.width = "0";
      progressFillEl.classList.remove("done");
      setRowCount(0);
      // 데이터가 없어도 그 달 달력은 그려서 월 이동이 가능하게 한다.
      prepareCalendar([], start, end);
      return;
    }

    // 기간 정보: 그 달 전체(1일 ~ 말일)
    const mm = String(m + 1).padStart(2, "0");
    const lastDayNum = new Date(y, m + 1, 0).getDate();
    periodInfoEl.textContent = `${mm}.01 ~ ${mm}.${String(lastDayNum).padStart(2, "0")}`;

    // 오늘(근무 중) row가 합계에 포함되는지 판정 (평일 & 공휴일 아님 & 제외 안 됨)
    const todayKey = todayRow ? todayRow.date.split(" ")[0] : null;
    const todayInTotal = todayRow && !todayRow.isWeekend &&
      !isHoliday(todayKey) && getOverride(todayKey).excluded !== true &&
      todayRow.workMinutes > 0;

    // (A) "총 초과/부족" = 오늘(근무 중)을 뺀 완료된 날들만
    const baseData = filteredData.filter((r) => !r.isWorking);
    const base = recalculateFromFilteredData(baseData);

    // (B) "총 초과/부족(지금 퇴근 시)" = (A) + 오늘 실시간 (포함 조건일 때)
    let nowOvertime = base.totalOvertime;
    let workedMinutes = base.totalWorkMinutes;
    let extraDays = 0;
    if (todayInTotal) {
      nowOvertime += todayRow.overtimeMinutes || 0;
      workedMinutes += todayRow.workMinutes || 0;
      extraDays = 1;
    }

    // 총 초과/부족 (완료된 날 기준)
    totalOvertimeEl.textContent = formatTotalOvertimeLabel(base.totalOvertime);
    totalOvertimeEl.className = "value " + (base.totalOvertime >= 0 ? "positive" : "negative");

    // 총 초과/부족(지금 퇴근 시) — 오늘 근무 중일 때만 별도 표시
    if (todayInTotal) {
      totalOvertimeNowItem.classList.remove("hidden");
      totalOvertimeNowEl.textContent = formatTotalOvertimeLabel(nowOvertime);
      totalOvertimeNowEl.className = "value " + (nowOvertime >= 0 ? "positive" : "negative");
    } else {
      totalOvertimeNowItem.classList.add("hidden");
    }

    // 퇴근 예정 / 남은 시간. 보고 있는 달에 오늘이 있고 완료된 날 기준 부족이면
    // 그 부족분을 남은 평일에 나눈 값도 주황 칩으로 보여준다.
    const todayInView = todayRow &&
      parseDateFromRow(todayRow.date) >= start && parseDateFromRow(todayRow.date) <= end;
    const shortage = todayInView && base.totalOvertime < 0 ? -base.totalOvertime : 0;
    updateExpectedEnd(todayRow, shortage);

    // 근무 진행도 (현재 시점 기준: 오늘 실시간 포함)
    const progressRequired = (base.weekdayCount + extraDays) * 480;
    progressInfoEl.textContent = `${absMinutesToString(workedMinutes)} / ${absMinutesToString(progressRequired)}`;
    const ratio = progressRequired > 0 ? workedMinutes / progressRequired : 0;
    progressFillEl.style.width = `${Math.min(100, Math.round(ratio * 100))}%`;
    progressFillEl.classList.toggle("done", ratio >= 1);

    // UI 렌더링
    prepareCalendar(filteredData, start, end);
    setRowCount(filteredData.length);
  }

  /**
   * 출근 시각과 휴가분으로 하루 목표 근무(기본 8시간=480분)를 채우는 퇴근 시각(분) 계산.
   * 점심(12:00~13:00) 차감은 calculateWorkMinutes 와 같은 규칙을 따른다.
   * @returns {number|null} 0시 기준 분. 휴가로 이미 충족이면 -1, 당일 안에 못 채우면 null
   */
  function calcExpectedEndMinutes(startStr, leaveMinutes, targetMinutes = 480) {
    const startMin = WorkTimeCalculator.parseTimeToMinutes(startStr);
    if (startMin === null) return null;
    const need = targetMinutes - (leaveMinutes || 0);
    if (need <= 0) return -1;
    for (let t = startMin; t < 24 * 60; t++) {
      const hhmm = minutesToTimeValue(t);
      if (WorkTimeCalculator.calculateWorkMinutes(startStr, hhmm) >= need) return t;
    }
    return null;
  }

  /**
   * 오늘부터 그 달 말일까지 남은 평일 목록 (오늘 포함, Date 배열).
   * 주말·공휴일 지정·합계 제외 날짜, 휴가 8시간 이상 입력한 날은 뺀다.
   */
  function getRemainingWeekdays(todayKey) {
    const today = parseDateFromRow(todayKey);
    const last = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    const result = [];
    for (let d = new Date(today); d <= last; d.setDate(d.getDate() + 1)) {
      const wd = d.getDay();
      if (wd === 0 || wd === 6) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const ov = getOverride(key);
      if (ov.holiday || ov.excluded) continue;
      if (key !== todayKey && (ov.leaveMinutes || 0) >= 480) continue;
      result.push(new Date(d));
    }
    return result;
  }

  /**
   * "부족분 반영" 설명 오버레이 내용 채우기
   */
  function fillShortageTip(shortage, remainDays, extra) {
    const WD = ["일", "월", "화", "수", "목", "금", "토"];
    const dayList = remainDays
      .map((d) => `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`)
      .join(", ");
    // [항목, 값, 아래 보조 줄]
    const rows = [
      ["이번 달 부족", absMinutesToString(shortage)],
      ["÷ 남은 평일", `${remainDays.length}일`, dayList],
      ["= 하루 추가", `+${absMinutesToString(extra)}`],
      ["오늘 목표", absMinutesToString(480 + extra)]
    ];
    shortageTipEl.textContent = "";
    const title = document.createElement("div");
    title.className = "info-tip-title";
    title.textContent = "부족분 반영 계산";
    shortageTipEl.appendChild(title);
    rows.forEach(([k, v, detail], i) => {
      const row = document.createElement("div");
      row.className = "info-tip-row" + (i === rows.length - 1 ? " strong" : "");
      const ks = document.createElement("span");
      ks.textContent = k;
      const vs = document.createElement("span");
      vs.textContent = v;
      row.append(ks, vs);
      shortageTipEl.appendChild(row);
      if (detail) {
        const det = document.createElement("div");
        det.className = "info-tip-detail";
        det.textContent = detail;
        shortageTipEl.appendChild(det);
      }
    });
    const note = document.createElement("div");
    note.className = "info-tip-note";
    note.textContent = "부족분을 오늘 포함 남은 평일로 나눠(1분 단위 올림) 오늘 몫을 더한 값";
    shortageTipEl.appendChild(note);
  }

  /**
   * "퇴근 예정" / "남은 시간" 요약 항목 갱신. 오늘 근무 중인 평일(공휴일 아님)에만 보인다.
   * @param {number} shortage - 이 달 완료된 날 기준 부족분(분, 양수). 있으면 남은 평일에
   *   나눈 하루 추가분을 더한 퇴근 예정/남은 시간을 "부족분 반영" 열에 함께 표시한다.
   */
  function updateExpectedEnd(todayRow, shortage) {
    todayPanel.classList.remove("hidden");
    todayPanel.classList.remove("has-sub");
    const hideAll = () => {
      todayPanel.classList.add("hidden");
      expectedEndItem.classList.add("hidden");
      remainTimeItem.classList.add("hidden");
    };
    const dateKey = todayRow ? todayRow.date.split(" ")[0] : null;
    if (!todayRow || todayRow.isWeekend || isHoliday(dateKey)) {
      hideAll();
      return;
    }
    const endMin = calcExpectedEndMinutes(todayRow.startTime, todayRow.leaveMinutes);
    if (endMin === null) {
      hideAll();
      return;
    }
    expectedEndItem.classList.remove("hidden");
    if (endMin === -1) {
      // 휴가로 8시간 충족: 남은 시간 줄은 의미 없으므로 숨김
      expectedEndEl.textContent = "휴가로 충족";
      expectedEndEl.className = "td-main positive";
      remainTimeItem.classList.add("hidden");
      return;
    }
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const diff = endMin - nowMin;
    const endText = minutesToTimeValue(endMin);
    const remainText = diff > 0 ? absMinutesToString(diff) : "지금 퇴근 가능";
    let endSub = null;
    let remainSub = null;

    // 이 달 부족분이 있으면 남은 평일에 나눈 하루 추가분을 더한 값을 주황 칩으로
    if (shortage > 0) {
      const remainDays = getRemainingWeekdays(dateKey);
      const days = remainDays.length;
      if (days > 0) {
        const extra = Math.ceil(shortage / days);
        const endMin2 = calcExpectedEndMinutes(todayRow.startTime, todayRow.leaveMinutes, 480 + extra);
        fillShortageTip(shortage, remainDays, extra);
        if (endMin2 === null) {
          endSub = "-";
          remainSub = "-";
        } else if (endMin2 >= 0) {
          const diff2 = endMin2 - nowMin;
          endSub = minutesToTimeValue(endMin2);
          remainSub = diff2 > 0 ? absMinutesToString(diff2) : "가능";
        }
      }
    }
    // 부족분 반영 값이 있을 때만 3번째 열(부족분 반영)을 보인다.
    todayPanel.classList.toggle("has-sub", endSub !== null);

    expectedEndEl.textContent = endText;
    expectedEndEl.className = "td-main";
    expectedEndSubEl.textContent = endSub || "";
    remainTimeItem.classList.remove("hidden");
    remainTimeEl.textContent = remainText;
    remainTimeEl.className = "td-main" + (diff > 0 ? "" : " positive");
    remainTimeSubEl.textContent = remainSub || "";
  }

  /**
   * 데이터 로드 및 표시
   */
  async function loadData() {
    loadingEl.classList.remove("hidden");
    contentEl.classList.add("hidden");
    errorMsgEl.classList.add("hidden");
    notOnPageEl.classList.add("hidden");

    try {
      const { isValid, tab } = await checkCurrentTab();

      if (!isValid) {
        loadingEl.classList.add("hidden");
        notOnPageEl.classList.remove("hidden");
        return;
      }

      const result = await fetchWorkHourData(tab);

      if (!result || !result.data || result.data.length === 0) {
        throw new Error("근무시간 데이터를 찾을 수 없습니다.");
      }

      // 원본 데이터 저장 (필터링용)
      rawData = result.data;
      rawTodayWorking = result.todayWorking || null;

      // 표시 월을 데이터의 가장 최근 월로 잡고 그 달을 조회/집계한다.
      calViewMonth = latestDataMonth() || new Date();
      renderMonth();

      loadingEl.classList.add("hidden");
      contentEl.classList.remove("hidden");

    } catch (error) {
      console.error("Error loading data:", error);
      loadingEl.classList.add("hidden");
      errorMsgEl.textContent = error.message || "데이터 로드 중 오류가 발생했습니다.";
      errorMsgEl.classList.remove("hidden");
    }
  }

  // 설정 창
  settingsBtn.addEventListener("click", openSettings);
  settingsCloseBtn.addEventListener("click", closeSettings);
  settingsModal.addEventListener("click", (e) => {
    if (e.target === settingsModal) closeSettings();
  });
  patternApplyBtn.addEventListener("click", async () => {
    if (selectedPos === null) return;
    await setInquiryPattern({ weekMonday: toDateKey(mondayOf(new Date())), pos: selectedPos });
    closeSettings();
  });
  patternClearBtn.addEventListener("click", async () => {
    await setInquiryPattern(null);
    closeSettings();
  });

  // 새로고침 버튼
  refreshBtn.addEventListener("click", () => {
    refreshBtn.querySelector("svg").style.animation = "spin 0.5s linear";
    setTimeout(() => {
      refreshBtn.querySelector("svg").style.animation = "";
    }, 500);
    loadData();
  });

  // 달력 월 이동
  prevMonthBtn.addEventListener("click", () => {
    if (!calViewMonth) return;
    calViewMonth = new Date(calViewMonth.getFullYear(), calViewMonth.getMonth() - 1, 1);
    renderMonth();
  });
  nextMonthBtn.addEventListener("click", () => {
    if (!calViewMonth) return;
    calViewMonth = new Date(calViewMonth.getFullYear(), calViewMonth.getMonth() + 1, 1);
    renderMonth();
  });

  // 달력 날짜 좌클릭 → 옵션 메뉴 열기 (이벤트 위임)
  calendarGrid.addEventListener("click", (e) => {
    const cell = e.target.closest(".cal-cell");
    if (!cell || cell.classList.contains("empty") || !cell.dataset.dateKey) return;
    openDayMenu(cell.dataset.dateKey, e.clientX, e.clientY);
  });

  // 달력 날짜 우클릭 → 동일 옵션 메뉴 (기본 컨텍스트 메뉴 막음)
  calendarGrid.addEventListener("contextmenu", (e) => {
    const cell = e.target.closest(".cal-cell");
    if (!cell || cell.classList.contains("empty") || !cell.dataset.dateKey) return;
    e.preventDefault();
    openDayMenu(cell.dataset.dateKey, e.clientX, e.clientY);
  });

  // 메뉴 항목 클릭
  dayMenu.addEventListener("click", (e) => {
    const item = e.target.closest(".day-menu-item");
    if (!item || item.classList.contains("disabled") || item.classList.contains("hidden")) return;
    handleMenuAction(item.dataset.act);
  });

  // 메뉴 바깥 클릭 / ESC 로 메뉴 닫기
  document.addEventListener("click", (e) => {
    if (!dayMenu.classList.contains("hidden") && !dayMenu.contains(e.target) &&
        !e.target.closest(".cal-cell")) {
      closeDayMenu();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeDayMenu();
      if (!editModal.classList.contains("hidden")) closeModal();
      if (!settingsModal.classList.contains("hidden")) closeSettings();
    }
  });

  // 휴가 프리셋 칩 클릭 → 입력란에 값 채움
  modalLeave.querySelectorAll(".preset-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const min = parseInt(chip.dataset.leave, 10) || 0;
      modalLeaveInput.value = min > 0 ? minutesToTimeValue(min) : "";
    });
  });

  // 모달 버튼
  modalCancel.addEventListener("click", closeModal);
  modalSave.addEventListener("click", saveModal);
  // 오버레이 바깥 클릭 시 닫기
  editModal.addEventListener("click", (e) => {
    if (e.target === editModal) closeModal();
  });

  // 초기 로드: 공휴일 목록 먼저 로드 후 데이터 로드
  (async () => {
    await loadOverrides();
    loadData();
  })();
});
