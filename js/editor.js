/**
 * js/editor.js
 * Trình soạn thảo plain-text dựa trên contenteditable có khả năng:
 * - Tô nổi in nghiêng chữ vàng trực tiếp mọi cụm cần bổ sung dạng [...] (VD: [cần bổ sung ...])
 *   mà vẫn giữ con trỏ, xuống dòng, bôi đen, bộ gõ tiếng Việt (IME/Unikey) chính xác 100%.
 * - Cung cấp API tương thích textarea (value, selectionStart, selectionEnd, setSelectionRange, setRangeText)
 *   để hoạt động mượt mà với bộ gõ tắt, Undo/Redo và định vị lỗi AI.
 */

export const BRACKET_PLACEHOLDER_REGEX = /\[[^\]\n]*\]/g;
const EXACT_BRACKET_REGEX = /^\[[^\]\n]*\]$/;

/**
 * Tìm tất cả các cụm [...] còn tồn tại trong một đoạn văn bản.
 */
export function findBracketPlaceholders(text) {
  if (!text) return [];
  const matches = [];
  const regex = new RegExp(BRACKET_PLACEHOLDER_REGEX.source, 'g');
  let m;
  while ((m = regex.exec(String(text))) !== null) {
    matches.push({
      text: m[0],
      start: m.index,
      end: m.index + m[0].length
    });
  }
  return matches;
}

/**
 * Chuẩn hóa ký tự xuống dòng sang '\n'.
 */
function normalizeNewlines(str) {
  return String(str || '').replace(/\r\n?/g, '\n');
}

/**
 * Trích xuất văn bản thuần từ cây DOM của trình soạn thảo,
 * đồng thời tính chính xác vị trí offset ký tự của một điểm DOM (container, offset).
 */
function walkDomToPlainText(root, targetPoints = []) {
  // Khi xóa hết nội dung trong contenteditable, trình duyệt thường để lại 1 thẻ <br> rỗng duy nhất
  if (
    root.childNodes.length === 1 &&
    root.firstChild.nodeType === Node.ELEMENT_NODE &&
    root.firstChild.tagName === 'BR'
  ) {
    return { text: '', offsets: targetPoints.map(() => 0) };
  }

  let text = '';
  const results = targetPoints.map(() => null);

  function checkPoints(node, offset) {
    for (let i = 0; i < targetPoints.length; i += 1) {
      if (results[i] === null && targetPoints[i].node === node && targetPoints[i].offset === offset) {
        results[i] = text.length;
      }
    }
  }

  function isBlockEl(node) {
    return (
      node.nodeType === Node.ELEMENT_NODE &&
      (node.tagName === 'DIV' || node.tagName === 'P' || node.tagName === 'LI')
    );
  }

  function traverse(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const val = node.nodeValue || '';
      for (let i = 0; i < targetPoints.length; i += 1) {
        if (results[i] === null && targetPoints[i].node === node) {
          const clamped = Math.max(0, Math.min(targetPoints[i].offset, val.length));
          results[i] = text.length + clamped;
        }
      }
      text += val;
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;

    if (node.tagName === 'BR') {
      if (node.dataset && node.dataset.sentinel === 'true') {
        checkPoints(node, 0);
        return;
      }
      checkPoints(node, 0);
      text += '\n';
      return;
    }

    const children = node.childNodes;
    for (let idx = 0; idx < children.length; idx += 1) {
      checkPoints(node, idx);
      const child = children[idx];

      // Nếu trình duyệt tự chèn <div>/<p> khi xuống dòng, thêm '\n' ngăn cách hợp lý
      if (node === root && isBlockEl(child) && idx > 0 && !text.endsWith('\n')) {
        text += '\n';
      }

      traverse(child);

      // Trường hợp <div><br></div> trống ở cuối dòng do trình duyệt tự tạo
      if (
        node === root &&
        isBlockEl(child) &&
        idx < children.length - 1 &&
        !text.endsWith('\n')
      ) {
        text += '\n';
      }
    }
    checkPoints(node, children.length);
  }

  traverse(root);

  return { text: normalizeNewlines(text), offsets: results };
}

/**
 * Tìm vị trí (node, offset) trong cây DOM tương ứng với chỉ số ký tự thuần.
 */
function resolveDomPosition(root, charIndex) {
  const clampedTarget = Math.max(0, charIndex);
  let consumed = 0;
  let lastTextNode = null;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const len = (node.nodeValue || '').length;
    if (clampedTarget <= consumed + len) {
      return { node, offset: clampedTarget - consumed };
    }
    consumed += len;
    lastTextNode = node;
    node = walker.nextNode();
  }

  if (lastTextNode) {
    return { node: lastTextNode, offset: (lastTextNode.nodeValue || '').length };
  }

  return { node: root, offset: 0 };
}

/**
 * Kiểm tra xem cấu trúc DOM hiện tại đã khớp hoàn toàn với quy tắc highlight [...] hay chưa.
 * Trả về false khi đang gõ bình thường không dính ngoặc vuông -> tránh mutate DOM khi dùng IME/Unikey.
 */
function needsDomNormalization(root) {
  const children = Array.from(root.childNodes);
  if (children.length === 0) return false;

  const lastChild = children[children.length - 1];
  const hasTrailingSentinel =
    lastChild.nodeType === Node.ELEMENT_NODE &&
    lastChild.tagName === 'BR' &&
    lastChild.dataset.sentinel === 'true';

  const contentNodes = hasTrailingSentinel ? children.slice(0, -1) : children;
  let fullText = '';

  for (const child of contentNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      const val = child.nodeValue || '';
      if (val.includes('\r')) return true;
      BRACKET_PLACEHOLDER_REGEX.lastIndex = 0;
      if (BRACKET_PLACEHOLDER_REGEX.test(val)) return true;
      fullText += val;
    } else if (
      child.nodeType === Node.ELEMENT_NODE &&
      child.tagName === 'SPAN' &&
      child.classList.contains('draft-placeholder')
    ) {
      if (child.childNodes.length !== 1 || child.firstChild.nodeType !== Node.TEXT_NODE) {
        return true;
      }
      const val = child.firstChild.nodeValue || '';
      if (!EXACT_BRACKET_REGEX.test(val)) {
        return true;
      }
      fullText += val;
    } else {
      // Phần tử lạ (<div>, <p>, <br>, <font>...) cần chuẩn hóa lại thành plain text
      return true;
    }
  }

  // Kiểm tra trường hợp hai node liền nhau tạo thành cặp [...] cắt ngang ranh giới node
  // (VD: Text("[abc") + Text("]") hoặc Text("[") + Span("[...]")...)
  const spans = contentNodes.filter((n) => n.nodeType === Node.ELEMENT_NODE);
  const expectedMatches = findBracketPlaceholders(fullText);
  if (spans.length !== expectedMatches.length) {
    return true;
  }

  // Nếu văn bản kết thúc bằng '\n' thì cần <br data-sentinel="true"> để hiển thị dòng trống cuối cùng
  const shouldHaveSentinel = fullText.endsWith('\n');
  if (shouldHaveSentinel !== hasTrailingSentinel) {
    return true;
  }

  return false;
}

/**
 * Dựng lại DOM phẳng gồm Text nodes và <span class="draft-placeholder">[...]</span>.
 */
function renderPlainTextWithHighlights(root, text) {
  const normalized = normalizeNewlines(text);
  const frag = document.createDocumentFragment();

  if (normalized.length > 0) {
    const regex = new RegExp(BRACKET_PLACEHOLDER_REGEX.source, 'g');
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(normalized)) !== null) {
      if (match.index > lastIndex) {
        frag.appendChild(document.createTextNode(normalized.slice(lastIndex, match.index)));
      }
      const span = document.createElement('span');
      span.className = 'draft-placeholder';
      span.textContent = match[0];
      frag.appendChild(span);
      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < normalized.length) {
      frag.appendChild(document.createTextNode(normalized.slice(lastIndex)));
    }

    if (normalized.endsWith('\n')) {
      const sentinel = document.createElement('br');
      sentinel.dataset.sentinel = 'true';
      frag.appendChild(sentinel);
    }
  }

  root.replaceChildren(frag);
  root.classList.toggle('is-empty', normalized.length === 0);
}

/**
 * Bộ điều khiển trình soạn thảo contenteditable có API tương thích textarea.
 */
export class DraftEditor {
  constructor(el) {
    if (!el) throw new Error('DraftEditor yêu cầu một phần tử DOM hợp lệ.');
    this.el = el;
    this._cachedValue = '';
    this._isComposing = false;

    this.el.setAttribute('contenteditable', 'true');
    this.el.setAttribute('spellcheck', 'false');
    this.el.setAttribute('role', 'textbox');
    this.el.setAttribute('aria-multiline', 'true');
    this.el.classList.add('is-empty');

    this._bindInternalHandlers();
  }

  _bindInternalHandlers() {
    this.el.addEventListener('compositionstart', () => {
      this._isComposing = true;
    });

    this.el.addEventListener('compositionend', () => {
      this._isComposing = false;
      this.syncFromDom({ preserveSelection: true });
    });

    // Chặn các phím định dạng rich-text (Ctrl+B, Ctrl+I, Ctrl+U)
    this.el.addEventListener('beforeinput', (e) => {
      if (
        e.inputType === 'formatBold' ||
        e.inputType === 'formatItalic' ||
        e.inputType === 'formatUnderline' ||
        e.inputType === 'formatStrikeThrough' ||
        e.inputType === 'formatSuperscript' ||
        e.inputType === 'formatSubscript'
      ) {
        e.preventDefault();
      }
    });

    // Chèn '\n' sạch khi nhấn Enter (tránh tạo <div>/<p> khác nhau giữa các trình duyệt)
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && !this._isComposing) {
        e.preventDefault();
        // Phát beforeinput insertLineBreak để hệ thống Undo/Redo ghi nhận điểm ngắt dòng
        this.el.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertLineBreak',
            data: '\n'
          })
        );
        const start = this.selectionStart;
        const end = this.selectionEnd;
        this.setRangeText('\n', start, end, 'end');
        this.el.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            inputType: 'insertLineBreak',
            data: '\n'
          })
        );
      }
    });

    // Chỉ dán văn bản thuần (plain text) từ clipboard
    this.el.addEventListener('paste', (e) => {
      e.preventDefault();
      const pasted = normalizeNewlines(e.clipboardData?.getData('text/plain') || '');
      this.el.dispatchEvent(
        new InputEvent('beforeinput', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertFromPaste',
          data: pasted
        })
      );
      const start = this.selectionStart;
      const end = this.selectionEnd;
      this.setRangeText(pasted, start, end, 'end');
      this.el.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          inputType: 'insertFromPaste',
          data: pasted
        })
      );
    });

    // Chỉ cho phép kéo thả văn bản thuần
    this.el.addEventListener('drop', (e) => {
      const dropped = e.dataTransfer?.getData('text/plain');
      if (typeof dropped === 'string') {
        e.preventDefault();
        const clean = normalizeNewlines(dropped);
        this.el.dispatchEvent(
          new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertFromDrop',
            data: clean
          })
        );
        const start = this.selectionStart;
        const end = this.selectionEnd;
        this.setRangeText(clean, start, end, 'end');
        this.el.dispatchEvent(
          new InputEvent('input', {
            bubbles: true,
            inputType: 'insertFromDrop',
            data: clean
          })
        );
      }
    });

    // Tự động đồng bộ cache & highlight [...] mỗi khi người dùng nhập liệu (trừ lúc đang gõ tổ hợp IME)
    this.el.addEventListener('input', (e) => {
      if (e.isComposing || this._isComposing) {
        this._cachedValue = walkDomToPlainText(this.el).text;
        this.el.classList.toggle('is-empty', this._cachedValue.length === 0);
        return;
      }
      this.syncFromDom({ preserveSelection: true });
    });
  }

  syncFromDom({ preserveSelection = true } = {}) {
    const sel = preserveSelection ? this._getSelectionOffsetsInternal() : null;
    const { text } = walkDomToPlainText(this.el);
    this._cachedValue = text;
    this.el.classList.toggle('is-empty', text.length === 0);

    if (needsDomNormalization(this.el)) {
      const savedScrollTop = this.el.scrollTop;
      renderPlainTextWithHighlights(this.el, text);
      if (sel && document.activeElement === this.el) {
        this.setSelectionRange(sel.start, sel.end);
      }
      this.el.scrollTop = savedScrollTop;
    }
  }

  _getSelectionOffsetsInternal() {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) {
      const len = this._cachedValue.length;
      return { start: len, end: len };
    }
    const range = selection.getRangeAt(0);
    if (!this.el.contains(range.startContainer) || !this.el.contains(range.endContainer)) {
      const len = this._cachedValue.length;
      return { start: len, end: len };
    }

    const { text, offsets } = walkDomToPlainText(this.el, [
      { node: range.startContainer, offset: range.startOffset },
      { node: range.endContainer, offset: range.endOffset }
    ]);
    const fallback = text.length;
    const start = offsets[0] !== null ? offsets[0] : fallback;
    const end = offsets[1] !== null ? offsets[1] : start;
    return {
      start: Math.min(start, end),
      end: Math.max(start, end)
    };
  }

  get value() {
    if (this._isComposing) {
      return walkDomToPlainText(this.el).text;
    }
    return this._cachedValue;
  }

  set value(newValue) {
    const normalized = normalizeNewlines(newValue);
    this._cachedValue = normalized;
    const savedScrollTop = this.el.scrollTop;
    renderPlainTextWithHighlights(this.el, normalized);
    this.el.scrollTop = savedScrollTop;
  }

  get selectionStart() {
    return this._getSelectionOffsetsInternal().start;
  }

  get selectionEnd() {
    return this._getSelectionOffsetsInternal().end;
  }

  get scrollTop() {
    return this.el.scrollTop;
  }

  set scrollTop(val) {
    this.el.scrollTop = val;
  }

  get clientHeight() {
    return this.el.clientHeight;
  }

  focus(options) {
    this.el.focus(options);
  }

  scrollTo(options) {
    this.el.scrollTo(options);
  }

  addEventListener(type, listener, options) {
    this.el.addEventListener(type, listener, options);
  }

  dispatchEvent(event) {
    return this.el.dispatchEvent(event);
  }

  setSelectionRange(start, end = start) {
    const len = this._cachedValue.length;
    const safeStart = Math.max(0, Math.min(Number(start) || 0, len));
    const safeEnd = Math.max(safeStart, Math.min(Number(end) || safeStart, len));

    const selection = window.getSelection();
    if (!selection) return;

    const startPos = resolveDomPosition(this.el, safeStart);
    const endPos = resolveDomPosition(this.el, safeEnd);

    const range = document.createRange();
    range.setStart(startPos.node, startPos.offset);
    range.setEnd(endPos.node, endPos.offset);

    selection.removeAllRanges();
    selection.addRange(range);
  }

  setRangeText(replacement, start = this.selectionStart, end = this.selectionEnd, selectMode = 'preserve') {
    const current = this.value;
    const safeStart = Math.max(0, Math.min(start, current.length));
    const safeEnd = Math.max(safeStart, Math.min(end, current.length));
    const cleanReplacement = normalizeNewlines(replacement);

    const nextText = current.slice(0, safeStart) + cleanReplacement + current.slice(safeEnd);
    const savedScrollTop = this.el.scrollTop;

    this._cachedValue = nextText;
    renderPlainTextWithHighlights(this.el, nextText);

    if (selectMode === 'select') {
      this.setSelectionRange(safeStart, safeStart + cleanReplacement.length);
    } else if (selectMode === 'start') {
      this.setSelectionRange(safeStart, safeStart);
    } else if (selectMode === 'end') {
      const endPos = safeStart + cleanReplacement.length;
      this.setSelectionRange(endPos, endPos);
    }

    this.el.scrollTop = savedScrollTop;
  }

  /**
   * Bôi đen một đoạn văn bản và cuộn mượt đoạn đó vào giữa khung soạn thảo.
   */
  selectAndScrollToRange(start, end) {
    this.el.focus({ preventScroll: true });
    this.setSelectionRange(start, end);

    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;

    const range = selection.getRangeAt(0);
    const rangeRect = range.getBoundingClientRect();
    const elRect = this.el.getBoundingClientRect();

    if (rangeRect.height > 0 || rangeRect.top !== 0) {
      const relativeTop = rangeRect.top - elRect.top + this.el.scrollTop;
      const targetScrollTop = Math.max(0, relativeTop - this.el.clientHeight / 2 + rangeRect.height / 2);
      this.el.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
    }
  }
}
