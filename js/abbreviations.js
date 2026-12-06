/**
 * js/abbreviations.js
 * Bộ gõ tắt chuyên ngành Chẩn đoán hình ảnh Việt Nam & logic bung từ khi nhấn Space / Tab.
 * Lưu tùy biến người dùng trong localStorage.
 */

const STORAGE_KEY = 'radreview_abbreviations_v1';

export const DEFAULT_ABBREVIATIONS = {
  kt: 'kích thước #',
  bt: 'bình thường',
  k: 'không thấy',
  kth: 'không thấy hình ảnh',
  dk: 'đường kính #',
  td: 'theo dõi',
  dd: 'đậm độ',
  gdd: 'giảm đậm độ',
  tdd: 'tăng đậm độ',
  ddd: 'đồng đậm độ',
  nt: 'ngấm thuốc',
  ntm: 'ngấm thuốc mạnh',
  knt: 'không ngấm thuốc',
  hpt: 'hạ phân thùy',
  dg: 'đường giữa không lệch',
  kdob: 'không thấy dịch tự do ổ bụng',
  khbl: 'không thấy hạch to bệnh lý',
  kdm: 'không giãn đường mật trong và ngoài gan',
  hckt: 'hạn chế khuếch tán trên DWI/ADC',
  tvdd: 'thoát vị đĩa đệm tầng',
  rsc: 'rách sụn chêm'
};

export function loadAbbreviations() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_ABBREVIATIONS };
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      // Tự động chuyển đổi các phím tắt mặc định cũ dùng "tỷ trọng" sang "đậm độ"
      let migrated = false;
      const legacyMap = {
        tt: ['tỷ trọng', 'dd', 'đậm độ'],
        gtt: ['giảm tỷ trọng', 'gdd', 'giảm đậm độ'],
        ttt: ['tăng tỷ trọng', 'tdd', 'tăng đậm độ'],
        dtt: ['đồng tỷ trọng', 'ddd', 'đồng đậm độ']
      };

      if (parsed.tdd === 'thoát vị đĩa đệm tầng') {
        delete parsed.tdd;
        if (!Object.prototype.hasOwnProperty.call(parsed, 'tvdd')) {
          parsed.tvdd = 'thoát vị đĩa đệm tầng';
        }
        migrated = true;
      }

      for (const [oldKey, [oldVal, newKey, newVal]] of Object.entries(legacyMap)) {
        if (parsed[oldKey] === oldVal) {
          delete parsed[oldKey];
          if (!Object.prototype.hasOwnProperty.call(parsed, newKey)) {
            parsed[newKey] = newVal;
          }
          migrated = true;
        }
      }

      if (migrated) {
        saveAbbreviations(parsed);
      }
      return parsed;
    }
  } catch (err) {
    console.warn('[RadReview] Không đọc được bộ gõ tắt từ localStorage:', err);
  }
  return { ...DEFAULT_ABBREVIATIONS };
}

export function saveAbbreviations(abbrMap) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(abbrMap));
  } catch (err) {
    console.warn('[RadReview] Không lưu được bộ gõ tắt:', err);
  }
}

export function resetAbbreviations() {
  const fresh = { ...DEFAULT_ABBREVIATIONS };
  saveAbbreviations(fresh);
  return fresh;
}

/**
 * Thử bung phím tắt ngay trước con trỏ khi người dùng nhấn Space hoặc Tab.
 * Trả về { expanded: boolean, key?: string, value?: string }
 */
export function tryExpandAbbreviation(textarea, triggerKey, abbrMap, onBeforeExpand) {
  if (!textarea || !abbrMap) return { expanded: false };
  if (triggerKey !== ' ' && triggerKey !== 'Tab') return { expanded: false };

  // Không bung nếu đang bôi đen một vùng văn bản
  if (textarea.selectionStart !== textarea.selectionEnd) {
    return { expanded: false };
  }

  const cursorPos = textarea.selectionStart;
  const textBefore = textarea.value.slice(0, cursorPos);

  // Tìm từ ngay sát trước con trỏ (chỉ gồm chữ cái không dấu/số, ngăn cách bởi khoảng trắng hoặc dấu câu)
  const match = textBefore.match(/(?:^|[\s(\[-])([A-Za-z0-9_]+)$/);
  if (!match) return { expanded: false };

  const rawWord = match[1];
  const lookupKey = rawWord.toLowerCase();

  if (!Object.prototype.hasOwnProperty.call(abbrMap, lookupKey)) {
    return { expanded: false };
  }

  let replacement = String(abbrMap[lookupKey]);

  // Nếu người dùng viết hoa chữ cái đầu (VD: "Kt" đầu câu), tự viết hoa chữ đầu cụm bung ra
  if (
    rawWord.length > 0 &&
    rawWord[0] === rawWord[0].toUpperCase() &&
    rawWord[0] !== rawWord[0].toLowerCase() &&
    replacement.length > 0
  ) {
    replacement = replacement[0].toUpperCase() + replacement.slice(1);
  }

  const wordStart = cursorPos - rawWord.length;
  const endsWithHash = replacement.endsWith('#');

  // Nếu nội dung kết thúc bằng '#' (VD: "kích thước #"), giữ nguyên '#' và đặt con trỏ ngay sau '#'
  // để bác sĩ gõ số đo trực tiếp ("#18 mm") hoặc nhấn Space ("# 18 mm") mà không ghi đè mất '#'.
  const trailingSpace = triggerKey === ' ' && !endsWithHash ? ' ' : '';
  const finalInsert = replacement + trailingSpace;

  if (typeof onBeforeExpand === 'function') {
    onBeforeExpand();
  }

  const savedScrollTop = textarea.scrollTop;
  textarea.setRangeText(finalInsert, wordStart, cursorPos, 'end');

  const newCaret = wordStart + finalInsert.length;
  textarea.setSelectionRange(newCaret, newCaret);
  textarea.scrollTop = savedScrollTop;

  // Phát sự kiện input để auto-save và cập nhật thống kê đồng bộ
  textarea.dispatchEvent(new Event('input', { bubbles: true }));

  return {
    expanded: true,
    key: rawWord,
    value: replacement
  };
}

/**
 * Đếm số ký tự '#' chưa có con số đi kèm phía sau (VD: "kích thước #", "kích thước # mm", "(#)").
 * Các số đo hợp lệ như "#18 mm" hoặc "# 18 mm" sẽ KHÔNG bị tính là lỗi.
 */
export function countUnfilledHashPlaceholders(text) {
  if (!text) return 0;
  const matches = String(text).match(/#(?![ \t]*\d)/g);
  return matches ? matches.length : 0;
}
