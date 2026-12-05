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
  tt: 'tỷ trọng',
  gtt: 'giảm tỷ trọng',
  ttt: 'tăng tỷ trọng',
  dtt: 'đồng tỷ trọng',
  nt: 'ngấm thuốc',
  ntm: 'ngấm thuốc mạnh',
  knt: 'không ngấm thuốc',
  hpt: 'hạ phân thùy #',
  dg: 'đường giữa không lệch',
  kdob: 'không thấy dịch tự do ổ bụng',
  khbl: 'không thấy hạch to bệnh lý',
  kdm: 'không giãn đường mật trong và ngoài gan',
  hckt: 'hạn chế khuếch tán trên DWI/ADC',
  tdd: 'thoát vị đĩa đệm tầng #',
  rsc: 'rách sụn chêm #'
};

export function loadAbbreviations() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_ABBREVIATIONS };
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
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
export function tryExpandAbbreviation(textarea, triggerKey, abbrMap) {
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
  const hasPlaceholder = replacement.includes('#');

  // Nếu nhấn Space và KHÔNG có placeholder '#', thêm sẵn dấu cách để gõ tiếp tự nhiên.
  // Nếu có '#', bôi đen sẵn ký tự '#' đầu tiên để gõ số đo ngay lập tức.
  const trailingSpace = triggerKey === ' ' && !hasPlaceholder ? ' ' : '';
  const finalInsert = replacement + trailingSpace;

  const savedScrollTop = textarea.scrollTop;
  textarea.setRangeText(finalInsert, wordStart, cursorPos, 'end');

  if (hasPlaceholder) {
    const hashOffset = replacement.indexOf('#');
    const selectStart = wordStart + hashOffset;
    textarea.setSelectionRange(selectStart, selectStart + 1);
  } else {
    const newCaret = wordStart + finalInsert.length;
    textarea.setSelectionRange(newCaret, newCaret);
  }

  textarea.scrollTop = savedScrollTop;

  // Phát sự kiện input để auto-save và highlight backdrop cập nhật đồng bộ
  textarea.dispatchEvent(new Event('input', { bubbles: true }));

  return {
    expanded: true,
    key: rawWord,
    value: replacement
  };
}

/**
 * Phím tắt F2: nhảy con trỏ đến ký tự '#' tiếp theo và bôi đen sẵn để nhập số đo ngay.
 * Hỗ trợ nhảy vòng từ Findings -> Impression -> Findings.
 */
export function jumpToNextPlaceholder(textareas) {
  if (!Array.isArray(textareas) || textareas.length === 0) return false;

  const activeEl = document.activeElement;
  let startIdx = textareas.indexOf(activeEl);
  if (startIdx === -1) startIdx = 0;

  const selectHashAt = (el, idx) => {
    el.focus();
    el.setSelectionRange(idx, idx + 1);
    // Cuộn nhẹ tới vùng con trỏ
    const linesBefore = el.value.slice(0, idx).split('\n').length - 1;
    const approxLineHeight = parseFloat(getComputedStyle(el).lineHeight) || 24;
    const targetTop = Math.max(0, linesBefore * approxLineHeight - el.clientHeight * 0.4);
    el.scrollTo({ top: targetTop, behavior: 'smooth' });
    return true;
  };

  // 1. Tìm từ vị trí con trỏ hiện tại trở về cuối ô đang focus
  const currentEl = textareas[startIdx];
  const searchFrom = activeEl === currentEl ? currentEl.selectionEnd : 0;
  const foundInCurrent = currentEl.value.indexOf('#', searchFrom);
  if (foundInCurrent !== -1) {
    return selectHashAt(currentEl, foundInCurrent);
  }

  // 2. Tìm sang các ô tiếp theo theo vòng tròn
  for (let offset = 1; offset < textareas.length; offset++) {
    const nextEl = textareas[(startIdx + offset) % textareas.length];
    const found = nextEl.value.indexOf('#', 0);
    if (found !== -1) {
      return selectHashAt(nextEl, found);
    }
  }

  // 3. Quay vòng về đầu ô hiện tại
  const wrapFound = currentEl.value.indexOf('#', 0);
  if (wrapFound !== -1) {
    return selectHashAt(currentEl, wrapFound);
  }

  return false;
}
