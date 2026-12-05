/**
 * js/highlighter.js
 * Lớp nền Highlight (Backdrop Overlay) đồng bộ thanh cuộn (scrollTop / scrollLeft)
 * giúp bôi đỏ trực tiếp vùng lỗi trên ô soạn thảo textarea mà không ảnh hưởng con trỏ gõ.
 */

const SEVERITY_PRIORITY = {
  high: 3,
  medium: 2,
  info: 1
};

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Tìm vị trí [start, end] của exact_quote trong text:
 * 1. Khớp nguyên văn chính xác (nhanh nhất, ưu tiên cao nhất).
 * 2. Fallback: khớp bỏ qua chênh lệch khoảng trắng/xuống dòng hoặc hoa-thường nếu AI chuẩn hóa nhẹ.
 */
function findQuoteRange(text, quote) {
  if (!text || !quote) return null;
  const cleanQuote = quote.trim();
  if (!cleanQuote) return null;

  // 1. Exact match
  const exactIdx = text.indexOf(cleanQuote);
  if (exactIdx !== -1) {
    return { start: exactIdx, end: exactIdx + cleanQuote.length };
  }

  // 2. Case-insensitive exact match
  const lowerIdx = text.toLowerCase().indexOf(cleanQuote.toLowerCase());
  if (lowerIdx !== -1) {
    return { start: lowerIdx, end: lowerIdx + cleanQuote.length };
  }

  // 3. Whitespace-tolerant regex match
  const tokens = cleanQuote.split(/\s+/).filter(Boolean).map(escapeRegExp);
  if (tokens.length > 0) {
    const pattern = new RegExp(tokens.join('\\s+'), 'i');
    const match = pattern.exec(text);
    if (match) {
      return { start: match.index, end: match.index + match[0].length };
    }
  }

  return null;
}

export class HighlightEditor {
  /**
   * @param {Object} opts
   * @param {string} opts.section - 'findings' | 'impression'
   * @param {HTMLElement} opts.wrapEl
   * @param {HTMLElement} opts.backdropEl
   * @param {HTMLElement} opts.highlightsEl
   * @param {HTMLTextAreaElement} opts.textareaEl
   * @param {Function} [opts.onMatchChange] - Callback báo danh sách issueId còn tồn tại trong text
   */
  constructor({ section, wrapEl, backdropEl, highlightsEl, textareaEl, onMatchChange }) {
    this.section = section;
    this.wrapEl = wrapEl;
    this.backdropEl = backdropEl;
    this.highlightsEl = highlightsEl;
    this.textareaEl = textareaEl;
    this.onMatchChange = onMatchChange;

    this.issues = [];
    this.matchedRanges = new Map(); // issueId -> { start, end }
    this.hoveredIssueId = null;
    this.flashingIssueId = null;
    this.flashTimer = null;
    this.showPassive = true;
    this.rafId = null;

    this._bindEvents();
    this.render();
  }

  _bindEvents() {
    this.textareaEl.addEventListener('scroll', () => {
      this.syncScroll();
    });

    this.textareaEl.addEventListener('input', () => {
      this.scheduleRender();
    });

    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => {
        this.syncScroll();
      });
      this._resizeObserver.observe(this.textareaEl);
    }
  }

  syncScroll() {
    this.backdropEl.scrollTop = this.textareaEl.scrollTop;
    this.backdropEl.scrollLeft = this.textareaEl.scrollLeft;
  }

  scheduleRender() {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.render();
    });
  }

  setShowPassive(show) {
    this.showPassive = Boolean(show);
    this.wrapEl.classList.toggle('highlights-hidden', !this.showPassive);
  }

  setIssues(issues) {
    this.issues = (issues || []).filter((item) => item.section === this.section);
    this.hoveredIssueId = null;
    this.flashingIssueId = null;
    this.render();
  }

  clearIssues() {
    this.issues = [];
    this.hoveredIssueId = null;
    this.flashingIssueId = null;
    this.matchedRanges.clear();
    this.render();
  }

  setHoveredIssue(issueId) {
    if (this.hoveredIssueId === issueId) return;
    this.hoveredIssueId = issueId;
    this.render();
  }

  /**
   * Bấm vào thẻ lỗi -> cuộn mượt tới đúng dòng, nháy đỏ rực và bôi đen cụm từ để gõ sửa ngay.
   */
  focusIssue(issueId) {
    const range = this.matchedRanges.get(issueId);
    if (!range) {
      // Nếu quote không tìm thấy (ví dụ người dùng đã sửa hoặc lỗi thiếu thông tin không gắn quote)
      this.textareaEl.focus();
      return false;
    }

    // Kích hoạt trạng thái nháy đỏ
    this.flashingIssueId = issueId;
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.render();

    // Xác định vị trí pixel chính xác của <mark> trong backdrop
    const markEl = this.highlightsEl.querySelector(`mark[data-issue-id="${CSS.escape(issueId)}"]`);
    if (markEl) {
      const targetScrollTop = Math.max(
        0,
        markEl.offsetTop - this.textareaEl.clientHeight / 2 + markEl.offsetHeight / 2
      );
      this.textareaEl.scrollTo({
        top: targetScrollTop,
        behavior: 'smooth'
      });
    }

    // Focus và bôi đen sẵn cụm từ sai để bác sĩ gõ đè sửa ngay
    this.textareaEl.focus({ preventScroll: true });
    this.textareaEl.setSelectionRange(range.start, range.end);

    // Đồng bộ lại thanh cuộn sau khi browser xử lý focus
    requestAnimationFrame(() => this.syncScroll());

    this.flashTimer = setTimeout(() => {
      this.flashingIssueId = null;
      this.render();
    }, 1350);

    return true;
  }

  /**
   * Tính toán các đoạn không chồng lấn để render HTML trong lớp nền backdrop.
   * Ưu tiên: issue đang hover / flash -> độ ưu tiên severity cao hơn -> xuất hiện trước.
   */
  _computeNonOverlappingSpans(text) {
    this.matchedRanges.clear();

    const candidates = [];
    for (const issue of this.issues) {
      const found = findQuoteRange(text, issue.exact_quote);
      if (found) {
        this.matchedRanges.set(issue.id, found);
        const isHot = issue.id === this.hoveredIssueId || issue.id === this.flashingIssueId;
        candidates.push({
          issue,
          start: found.start,
          end: found.end,
          priority: (isHot ? 100 : 0) + (SEVERITY_PRIORITY[issue.severity] || 1)
        });
      }
    }

    // Sắp xếp theo priority giảm dần để giữ ưu tiên cao khi chồng lấn
    candidates.sort((a, b) => b.priority - a.priority || a.start - b.start);

    const accepted = [];
    for (const cand of candidates) {
      const overlaps = accepted.some(
        (existing) => !(cand.end <= existing.start || cand.start >= existing.end)
      );
      if (!overlaps) {
        accepted.push(cand);
      }
    }

    // Sắp xếp lại theo thứ tự xuất hiện từ đầu tới cuối văn bản
    accepted.sort((a, b) => a.start - b.start);
    return accepted;
  }

  render() {
    const text = this.textareaEl.value || '';
    const spans = this._computeNonOverlappingSpans(text);

    if (spans.length === 0) {
      // Bảo toàn chiều cao khi có dòng trống cuối cùng
      const safeText = text.endsWith('\n') ? text + ' ' : text;
      this.highlightsEl.innerHTML = escapeHtml(safeText);
      this.syncScroll();
      if (this.onMatchChange) {
        this.onMatchChange(this.section, new Set());
      }
      return;
    }

    let html = '';
    let cursor = 0;

    for (const span of spans) {
      if (span.start > cursor) {
        html += escapeHtml(text.slice(cursor, span.start));
      }

      const snippet = text.slice(span.start, span.end);
      const classes = ['hl-mark', 'hl-passive', `hl-sev-${span.issue.severity || 'medium'}`];
      if (span.issue.id === this.hoveredIssueId) classes.push('hl-hover');
      if (span.issue.id === this.flashingIssueId) classes.push('hl-flash');

      html += `<mark class="${classes.join(' ')}" data-issue-id="${escapeHtml(span.issue.id)}">${escapeHtml(snippet)}</mark>`;
      cursor = span.end;
    }

    if (cursor < text.length) {
      html += escapeHtml(text.slice(cursor));
    }

    // Bù khoảng trắng khi textarea kết thúc bằng dấu xuống dòng để chiều cao cuộn khớp 100%
    if (text.endsWith('\n')) {
      html += ' ';
    }

    this.highlightsEl.innerHTML = html;
    this.syncScroll();

    if (this.onMatchChange) {
      this.onMatchChange(this.section, new Set(this.matchedRanges.keys()));
    }
  }
}
