/**
 * 근무시간 계산 유틸리티
 * Python crawler.py 로직을 JavaScript로 포팅
 */

const WorkTimeCalculator = {
  /**
   * 시간 문자열을 분 단위로 변환
   * @param {string} timeStr - "HH:MM" 형식의 시간 문자열
   * @returns {number|null} 분 단위 시간 (0시 기준), 파싱 실패시 null
   */
  parseTimeToMinutes(timeStr) {
    if (!timeStr || timeStr === "-" || timeStr.trim() === "" || timeStr.includes("--")) {
      return null;
    }

    const trimmed = timeStr.trim();
    const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) {
      return null;
    }

    const hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);

    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
      return null;
    }

    return hours * 60 + minutes;
  },

  /**
   * 기간 문자열("HH:MM")을 분으로 변환. 시각이 아닌 '소요 시간'용.
   * "00:00"이나 빈 값/"-"/"--:--" 는 0분으로 처리.
   * @param {string} durStr - "HH:MM" 형식의 기간 문자열
   * @returns {number} 분 단위 기간 (파싱 실패 시 0)
   */
  parseDurationToMinutes(durStr) {
    if (!durStr) return 0;
    const trimmed = durStr.trim();
    if (trimmed === "" || trimmed === "-" || trimmed.includes("--")) return 0;

    const match = trimmed.match(/^(\d{1,3}):(\d{2})$/);
    if (!match) return 0;

    const hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    if (minutes < 0 || minutes > 59) return 0;

    return hours * 60 + minutes;
  },

  /**
   * 순근무시간 계산 (점심시간 12:00-13:00 차감)
   * @param {string} startStr - 출근 시간 "HH:MM"
   * @param {string} endStr - 퇴근 시간 "HH:MM"
   * @returns {number} 순근무시간 (분)
   */
  calculateWorkMinutes(startStr, endStr) {
    const startMinutes = this.parseTimeToMinutes(startStr);
    const endMinutes = this.parseTimeToMinutes(endStr);

    if (startMinutes === null || endMinutes === null) {
      return 0;
    }

    // 총 근무 시간 (분)
    let totalMinutes = endMinutes - startMinutes;
    if (totalMinutes < 0) {
      totalMinutes = 0;
    }

    // 점심시간 (12:00-13:00 = 720-780분)
    const lunchStart = 12 * 60; // 720
    const lunchEnd = 13 * 60;   // 780

    // 점심시간과 겹치는 부분 계산
    if (startMinutes < lunchEnd && endMinutes > lunchStart) {
      const overlapStart = Math.max(startMinutes, lunchStart);
      const overlapEnd = Math.min(endMinutes, lunchEnd);
      const lunchOverlap = overlapEnd - overlapStart;
      totalMinutes -= lunchOverlap;
    }

    return Math.max(0, totalMinutes);
  },

  /**
   * 초과근무 계산 (평일 8시간 = 480분 기준)
   * @param {number} workMinutes - 순근무시간 (분)
   * @param {boolean} isWeekend - 주말 여부
   * @returns {number} 초과근무 시간 (분), 음수면 부족
   */
  calculateOvertime(workMinutes, isWeekend) {
    if (isWeekend || workMinutes === 0) {
      return 0;
    }
    return workMinutes - 480; // 8시간 = 480분
  },

  /**
   * 현재 시간을 "HH:MM" 형식으로 반환
   * @returns {string} 현재 시간 문자열
   */
  getCurrentTimeStr() {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  },

  /**
   * 분을 "H:MM" 또는 "-H:MM" 형식으로 변환
   * @param {number} minutes - 분
   * @returns {string} 형식화된 시간 문자열
   */
  minutesToString(minutes) {
    const absMinutes = Math.abs(minutes);
    const hours = Math.floor(absMinutes / 60);
    const mins = absMinutes % 60;
    const sign = minutes < 0 ? "-" : "";
    return `${sign}${hours}:${mins.toString().padStart(2, "0")}`;
  },

  /**
   * 날짜 문자열에서 요일 정보 추출
   * @param {string} dateStr - 날짜 문자열 (예: "2026-01-13 (화)")
   * @returns {{weekday: string, isWeekend: boolean}}
   */
  parseWeekday(dateStr) {
    // "2026-01-13 (화)" 형식에서 요일 추출
    const match = dateStr.match(/\(([월화수목금토일])\)/);
    if (match) {
      const weekday = match[1];
      const isWeekend = weekday === "토" || weekday === "일";
      return { weekday, isWeekend };
    }
    return { weekday: "?", isWeekend: false };
  },

  /**
   * 날짜 문자열에서 ISO 8601 주차 번호와 연도 반환
   * @param {string} dateStr - 날짜 문자열 (예: "2026-01-13 (화)")
   * @returns {{year: number, week: number, weekLabel: string}}
   */
  getWeekInfo(dateStr) {
    // "2026-01-13" 부분 추출
    const datePart = dateStr.split(" ")[0];
    const [year, month, day] = datePart.split("-").map(Number);

    const date = new Date(year, month - 1, day);

    // ISO 8601 주차 계산
    const thursday = new Date(date);
    thursday.setDate(date.getDate() - ((date.getDay() + 6) % 7) + 3);

    const firstThursday = new Date(thursday.getFullYear(), 0, 4);
    firstThursday.setDate(firstThursday.getDate() - ((firstThursday.getDay() + 6) % 7) + 3);

    const weekNum = Math.round((thursday - firstThursday) / (7 * 24 * 60 * 60 * 1000)) + 1;
    const weekYear = thursday.getFullYear();

    return {
      year: weekYear,
      week: weekNum,
      weekLabel: `${weekYear}-W${weekNum.toString().padStart(2, "0")}`
    };
  },

  /**
   * 일별 데이터를 주차별로 그룹화
   * @param {Array} workData - 일별 근무 데이터 배열
   * @returns {Array} 주차별 집계 데이터
   */
  groupByWeek(workData) {
    const weekMap = new Map();

    workData.forEach((day) => {
      const { weekLabel } = this.getWeekInfo(day.date);

      if (!weekMap.has(weekLabel)) {
        weekMap.set(weekLabel, {
          weekLabel: weekLabel,
          days: [],
          totalWorkMinutes: 0,
          totalOvertimeMinutes: 0,
          dayCount: 0
        });
      }

      const weekData = weekMap.get(weekLabel);
      weekData.days.push(day);
      weekData.totalWorkMinutes += day.workMinutes || 0;

      // 주말 제외하고 초과근무 집계
      if (!day.isWeekend && day.workMinutes > 0) {
        weekData.totalOvertimeMinutes += day.overtimeMinutes || 0;
        weekData.dayCount++;
      }
    });

    // 주차 순으로 정렬하여 배열 반환
    const result = Array.from(weekMap.values()).sort((a, b) =>
      a.weekLabel.localeCompare(b.weekLabel)
    );

    // 각 주차의 날짜 범위 계산
    result.forEach((week) => {
      if (week.days.length > 0) {
        const dates = week.days.map(d => d.date.split(" ")[0]).sort();
        const firstDate = dates[0].substring(5); // "01-13"
        const lastDate = dates[dates.length - 1].substring(5); // "01-17"
        week.weekRange = `${firstDate} ~ ${lastDate}`;
      } else {
        week.weekRange = "-";
      }
      // 메모리 절약을 위해 days 배열 제거
      delete week.days;
    });

    return result;
  }
};

// Content script와 popup에서 모두 사용 가능하도록 전역 노출
if (typeof window !== "undefined") {
  window.WorkTimeCalculator = WorkTimeCalculator;
}
