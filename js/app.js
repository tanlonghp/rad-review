/**
 * js/app.js
 * Điều phối trạng thái ứng dụng RadReview:
 * - Tự động lưu nháp & Hàng đợi ca đang đọc dở (Hold Queue)
 * - Bộ mẫu báo cáo, gõ tắt Space/Tab, phím tắt Ctrl+Enter và cảnh báo dấu '#' chưa điền số
 * - Tích hợp AI đa nhà cung cấp (Gemini & DeepSeek) + chế độ mô phỏng Demo
 * - Kết nối 4 thẻ kết quả với bôi đen trực tiếp trên ô soạn thảo & checkbox đánh dấu lỗi đã xem
 */

import {
  REPORT_TEMPLATES,
  SAMPLE_ERROR_CASE,
  DEMO_REVIEW_RESULT,
  DEMO_REVIEW_RESULT_SENIOR,
  getTemplateById
} from './templates.js';

import {
  loadAbbreviations,
  saveAbbreviations,
  resetAbbreviations,
  tryExpandAbbreviation,
  countUnfilledHashPlaceholders
} from './abbreviations.js';

import {
  GEMINI_MODELS,
  DEFAULT_GEMINI_MODEL,
  REVIEW_ROLES,
  DEFAULT_REVIEW_ROLE,
  MODEL_CATALOG,
  resolveGeminiModel,
  resolveReviewRole,
  reviewRadiologyReport,
  formatVnd
} from './api.js';

// ============================================================================
// STORAGE KEYS & DEFAULTS
// ============================================================================
const KEYS = {
  SETTINGS: 'radreview_settings_v1',
  DRAFT: 'radreview_draft_v1',
  QUEUE: 'radreview_queue_v1',
  STATS: 'radreview_session_stats_v1'
};

const SETTINGS_SCHEMA_VERSION = 2;

const DEFAULT_SETTINGS = {
  settingsVersion: SETTINGS_SCHEMA_VERSION,
  theme: 'light',
  provider: 'gemini', // 'gemini' | 'deepseek'
  geminiModel: DEFAULT_GEMINI_MODEL, // 'gemini-4-hydrogen' | 'gemini-3.8-flash' | 'gemini-3.5-flash-lite'
  reviewRole: DEFAULT_REVIEW_ROLE, // 'junior' | 'senior'
  geminiApiKey: '',
  deepseekApiKey: '',
  usdToVnd: 25500,
  customRules: ''
};

// ============================================================================
// APPLICATION STATE
// ============================================================================
const state = {
  settings: { ...DEFAULT_SETTINGS },
  abbreviations: {},
  draft: createEmptyDraft(),
  queue: [],
  sessionStats: { count: 0, totalTokens: 0, totalVnd: 0 },
  flattenedIssues: [],
  issuesByGroup: {
    logic: [],
    terminology: [],
    missing: []
  },
  history: {
    stack: [],
    index: -1,
    timer: null,
    isComposing: false,
    maxEntries: 100
  },
  isReviewing: false,
  abortController: null,
  saveTimer: null
};

function createEmptyDraft(templateId = 'ct_abdomen') {
  return {
    id: `case_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    templateId,
    clinicalContext: '',
    findings: '',
    impression: '',
    updatedAt: Date.now(),
    aiResult: null,
    lastUsage: null,
    reviewRole: null,
    isDemo: false,
    dismissedIssueIds: [],
    appliedIssueIds: []
  };
}

// ============================================================================
// DOM REFERENCES
// ============================================================================
const dom = {};

function cacheDom() {
  const ids = [
    'templateSelect', 'btnApplyTemplate', 'btnViewChecklist', 'checklistBadgeText',
    'roleSwitcherGroup', 'btnRoleJunior', 'btnRoleSenior',
    'geminiModeGroup', 'btnModeHydrogen', 'btnModeFlash', 'btnModeFlashLite', 'deepseekActiveBadge',
    'btnToggleQueue', 'queueCountBadge', 'btnThemeToggle', 'btnOpenSettings',
    'queueBar', 'btnHoldAndNew', 'btnCloseQueue', 'queueList',
    'mobileIssueBadge',
    'clinicalContext', 'btnLoadSample', 'btnHoldCase', 'btnClearEditor',
    'saveStatus',
    'findingsInput', 'impressionInput',
    'btnCopyDraft', 'btnUndo', 'btnRedo', 'btnReviewAI',
    'reviewStatusPill', 'lastTokenText', 'sessionCostText', 'reviewBody',
    'reviewEmptyState', 'btnEmptyOpenSettings', 'btnRunDemoReview',
    'reviewLoadingState', 'loadingTitle', 'loadingSubtitle',
    'reviewErrorState', 'reviewErrorMessage', 'btnDismissError', 'btnErrorOpenSettings', 'btnErrorRunDemo',
    'reviewResults', 'reviewSummaryBanner',
    'countLogic', 'listLogic',
    'titleCardTerminology', 'countTerminology', 'listTerminology',
    'titleCardMissing', 'countMissing', 'listMissing',
    'btnCopyRIS', 'btnApplyRevised', 'revisedFindings', 'revisedImpression',
    'settingsModal', 'btnCloseSettings', 'btnSaveSettings',
    'geminiModelSelect', 'geminiApiKey', 'deepseekApiKey', 'usdToVndRate', 'settingsSessionSummary', 'btnResetStats',
    'customRulesInput',
    'newAbbrKey', 'newAbbrValue', 'btnAddAbbr', 'abbrTableBody', 'btnResetAbbr',
    'checklistModal', 'checklistModalTitle', 'checklistModalBody', 'btnCloseChecklist', 'btnCloseChecklistFooter',
    'toastContainer'
  ];

  for (const id of ids) {
    dom[id] = document.getElementById(id);
  }
  dom.workspace = document.querySelector('.workspace');
  dom.mobileTabs = document.querySelectorAll('.mobile-tab');
  dom.settingsTabs = document.querySelectorAll('.modal-tab');
  dom.settingsPanels = document.querySelectorAll('.settings-panel');
  dom.providerRadios = document.querySelectorAll('input[name="aiProvider"]');
  dom.reviewRoleRadios = document.querySelectorAll('input[name="reviewRole"]');
}

// ============================================================================
// TEXT SELECTION (BÔI ĐEN CỤM TỪ LỖI TRÊN TEXTAREA)
// ============================================================================
function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findQuoteRange(text, quote) {
  if (!text || !quote) return null;
  const cleanQuote = quote.trim();
  if (!cleanQuote) return null;

  // 1. Khớp nguyên văn chính xác
  const exactIdx = text.indexOf(cleanQuote);
  if (exactIdx !== -1) {
    return { start: exactIdx, end: exactIdx + cleanQuote.length };
  }

  // 2. Khớp không phân biệt hoa thường
  const lowerIdx = text.toLowerCase().indexOf(cleanQuote.toLowerCase());
  if (lowerIdx !== -1) {
    return { start: lowerIdx, end: lowerIdx + cleanQuote.length };
  }

  // 3. Khớp dung sai khoảng trắng / xuống dòng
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

function getTextareaForSection(section) {
  return section === 'impression' ? dom.impressionInput : dom.findingsInput;
}

function measureTextOffsetTop(textarea, charIndex) {
  const cs = getComputedStyle(textarea);
  const mirror = document.createElement('div');
  mirror.style.position = 'fixed';
  mirror.style.top = '-99999px';
  mirror.style.left = '-99999px';
  mirror.style.visibility = 'hidden';
  mirror.style.pointerEvents = 'none';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.overflowWrap = 'break-word';
  mirror.style.wordWrap = 'break-word';
  mirror.style.boxSizing = 'border-box';
  mirror.style.width = `${textarea.clientWidth}px`;
  mirror.style.fontFamily = cs.fontFamily;
  mirror.style.fontSize = cs.fontSize;
  mirror.style.fontWeight = cs.fontWeight;
  mirror.style.lineHeight = cs.lineHeight;
  mirror.style.letterSpacing = cs.letterSpacing;
  mirror.style.paddingTop = cs.paddingTop;
  mirror.style.paddingRight = cs.paddingRight;
  mirror.style.paddingBottom = '0';
  mirror.style.paddingLeft = cs.paddingLeft;
  mirror.style.tabSize = cs.tabSize;

  mirror.textContent = (textarea.value || '').slice(0, charIndex);
  const marker = document.createElement('span');
  marker.textContent = '\u200b';
  mirror.appendChild(marker);

  document.body.appendChild(mirror);
  const top = marker.offsetTop;
  mirror.remove();
  return top;
}

function selectRangeInTextarea(textarea, start, end) {
  if (!textarea) return;
  const offsetTop = measureTextOffsetTop(textarea, start);
  const targetScrollTop = Math.max(0, offsetTop - textarea.clientHeight / 2 + 16);

  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(start, end);
  textarea.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
}

function selectIssueInEditor(issue) {
  if (!issue) return false;
  const applied = isIssueApplied(issue.id);
  const edit = applied ? getApplicableEdit(issue) : null;
  const targetSection = applied && edit ? edit.targetSection : issue.section;
  const searchQuote = applied && edit ? edit.text : issue.exact_quote;
  const textarea = getTextareaForSection(targetSection);
  const range = findQuoteRange(textarea.value || '', searchQuote);
  if (!range) {
    textarea.focus();
    return false;
  }

  selectRangeInTextarea(textarea, range.start, range.end);
  return true;
}

function countUnfilledHashesInDraft(findingsText, impressionText) {
  return (
    countUnfilledHashPlaceholders(findingsText) +
    countUnfilledHashPlaceholders(impressionText)
  );
}

// ============================================================================
// STORAGE HELPERS
// ============================================================================
function loadPersistedState() {
  try {
    const rawSettings = localStorage.getItem(KEYS.SETTINGS);
    if (rawSettings) {
      const parsed = JSON.parse(rawSettings);
      if (parsed && typeof parsed === 'object') {
        const isLegacy = Number(parsed.settingsVersion || 1) < SETTINGS_SCHEMA_VERSION;
        state.settings = {
          ...DEFAULT_SETTINGS,
          ...parsed,
          settingsVersion: SETTINGS_SCHEMA_VERSION,
          theme: isLegacy ? 'light' : (parsed.theme === 'dark' ? 'dark' : 'light'),
          geminiModel: isLegacy ? DEFAULT_GEMINI_MODEL : resolveGeminiModel(parsed.geminiModel),
          reviewRole: resolveReviewRole(parsed.reviewRole)
        };
        delete state.settings.geminiMode;
        if (isLegacy) {
          saveSettings();
        }
      }
    }
  } catch (err) {
    console.warn('[RadReview] Lỗi đọc cài đặt:', err);
  }

  state.abbreviations = loadAbbreviations();

  try {
    const rawQueue = localStorage.getItem(KEYS.QUEUE);
    if (rawQueue) {
      const parsed = JSON.parse(rawQueue);
      if (Array.isArray(parsed)) state.queue = parsed;
    }
  } catch (err) {
    console.warn('[RadReview] Lỗi đọc hàng đợi:', err);
  }

  try {
    const rawDraft = localStorage.getItem(KEYS.DRAFT);
    if (rawDraft) {
      const parsed = JSON.parse(rawDraft);
      if (parsed && typeof parsed === 'object') {
        state.draft = {
          ...createEmptyDraft(),
          ...parsed,
          dismissedIssueIds: Array.isArray(parsed.dismissedIssueIds) ? parsed.dismissedIssueIds : [],
          appliedIssueIds: Array.isArray(parsed.appliedIssueIds) ? parsed.appliedIssueIds : []
        };
      }
    }
  } catch (err) {
    console.warn('[RadReview] Lỗi đọc bản nháp:', err);
  }

  try {
    const rawStats = localStorage.getItem(KEYS.STATS);
    if (rawStats) {
      const parsed = JSON.parse(rawStats);
      if (parsed && typeof parsed === 'object') {
        state.sessionStats = {
          count: Number(parsed.count || 0),
          totalTokens: Number(parsed.totalTokens || 0),
          totalVnd: Number(parsed.totalVnd || 0)
        };
      }
    }
  } catch (err) {
    console.warn('[RadReview] Lỗi đọc thống kê phiên:', err);
  }
}

function saveSettings() {
  try {
    localStorage.setItem(KEYS.SETTINGS, JSON.stringify(state.settings));
  } catch (err) {
    console.warn('[RadReview] Không lưu được cài đặt:', err);
  }
}

function saveQueue() {
  try {
    localStorage.setItem(KEYS.QUEUE, JSON.stringify(state.queue));
  } catch (err) {
    console.warn('[RadReview] Không lưu được hàng đợi:', err);
  }
}

function saveStats() {
  try {
    localStorage.setItem(KEYS.STATS, JSON.stringify(state.sessionStats));
  } catch (err) {
    console.warn('[RadReview] Không lưu được thống kê:', err);
  }
}

function saveDraftNow() {
  if (state.saveTimer) {
    clearTimeout(state.saveTimer);
    state.saveTimer = null;
  }
  state.draft.updatedAt = Date.now();
  try {
    localStorage.setItem(KEYS.DRAFT, JSON.stringify(state.draft));
    dom.saveStatus.textContent = 'Đã lưu nháp';
    dom.saveStatus.classList.remove('saving');
  } catch (err) {
    console.warn('[RadReview] Không lưu được bản nháp:', err);
  }
}

function scheduleSaveDraft() {
  dom.saveStatus.textContent = 'Đang lưu...';
  dom.saveStatus.classList.add('saving');
  if (state.saveTimer) clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(saveDraftNow, 250);
}

// ============================================================================
// UI UTILITIES (Toast, Clipboard, Formatting)
// ============================================================================
function showToast(message, type = 'success') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  dom.toastContainer.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3000);
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const helper = document.createElement('textarea');
  helper.value = text;
  helper.style.position = 'fixed';
  helper.style.opacity = '0';
  document.body.appendChild(helper);
  helper.focus();
  helper.select();
  document.execCommand('copy');
  helper.remove();
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTimeShort(ts) {
  try {
    return new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function isDraftNonEmpty(draft) {
  return Boolean(
    (draft.clinicalContext || '').trim() ||
    (draft.findings || '').trim() ||
    (draft.impression || '').trim()
  );
}

// ============================================================================
// THEME & HEADER CONTROLS
// ============================================================================
function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme === 'dark' ? 'dark' : 'light');
}

function renderProviderControls() {
  const isGemini = state.settings.provider !== 'deepseek';
  dom.geminiModeGroup.classList.toggle('hidden', !isGemini);
  dom.deepseekActiveBadge.classList.toggle('hidden', isGemini);

  const activeModel = resolveGeminiModel(state.settings.geminiModel);
  dom.btnModeHydrogen.classList.toggle('active', activeModel === GEMINI_MODELS.HYDROGEN);
  dom.btnModeFlash.classList.toggle('active', activeModel === GEMINI_MODELS.FLASH);
  dom.btnModeFlashLite.classList.toggle('active', activeModel === GEMINI_MODELS.FLASH_LITE);
  if (dom.geminiModelSelect) {
    dom.geminiModelSelect.value = activeModel;
  }
}

function renderReviewRoleControls() {
  const role = resolveReviewRole(state.settings.reviewRole);
  const isSenior = role === REVIEW_ROLES.SENIOR;
  dom.btnRoleJunior.classList.toggle('active', !isSenior);
  dom.btnRoleSenior.classList.toggle('active', isSenior);
  dom.reviewRoleRadios.forEach((radio) => {
    radio.checked = radio.value === role;
  });
  updateChecklistBadge();
  if (!state.draft.aiResult) {
    syncReviewCardTitles(role);
  }
}

function syncReviewCardTitles(role) {
  const isSenior = resolveReviewRole(role) === REVIEW_ROLES.SENIOR;
  if (dom.titleCardTerminology) {
    dom.titleCardTerminology.textContent = isSenior
      ? '2. Chính tả, Thuật ngữ & Quy cách'
      : '2. Thuật ngữ & Gợi ý phân độ';
  }
  if (dom.titleCardMissing) {
    dom.titleCardMissing.textContent = isSenior
      ? '3. Bố cục & Quy cách đánh số'
      : '3. Chi tiết chuyên môn còn thiếu';
  }
}

function populateTemplateSelect() {
  dom.templateSelect.innerHTML = REPORT_TEMPLATES.map(
    (tpl) => `<option value="${escapeHtml(tpl.id)}">${escapeHtml(tpl.name)}</option>`
  ).join('');
  dom.templateSelect.value = state.draft.templateId || 'ct_abdomen';
  updateChecklistBadge();
}

function updateChecklistBadge() {
  const tpl = getTemplateById(state.draft.templateId);
  const isSenior = resolveReviewRole(state.settings.reviewRole) === REVIEW_ROLES.SENIOR;
  dom.checklistBadgeText.textContent = `Checklist: ${tpl.modalityBadge}`;
  dom.btnViewChecklist.classList.toggle('is-inactive', isSenior);
  dom.btnViewChecklist.title = isSenior
    ? `Checklist chuyên khoa (${tpl.gradingSystems.join(', ')}) — chỉ gửi kèm AI ở chế độ Junior`
    : `Xem checklist & phân độ sẽ gửi kèm AI ở chế độ Junior (${tpl.gradingSystems.join(', ')})`;
}

// ============================================================================
// EDITOR SYNC & UNDO / REDO HISTORY
// ============================================================================
const HISTORY_COMMIT_DELAY_MS = 450;

function getFieldElement(fieldKey) {
  if (fieldKey === 'clinicalContext') return dom.clinicalContext;
  if (fieldKey === 'impression') return dom.impressionInput;
  if (fieldKey === 'findings') return dom.findingsInput;
  return null;
}

function getActiveEditorFieldKey() {
  const el = document.activeElement;
  if (el === dom.clinicalContext) return 'clinicalContext';
  if (el === dom.findingsInput) return 'findings';
  if (el === dom.impressionInput) return 'impression';
  return null;
}

function captureHistorySnapshot(preferredField = null) {
  const activeField = preferredField || getActiveEditorFieldKey();
  const activeEl = getFieldElement(activeField);
  const hasSelection = activeEl && typeof activeEl.selectionStart === 'number';
  return {
    clinicalContext: state.draft.clinicalContext || '',
    findings: state.draft.findings || '',
    impression: state.draft.impression || '',
    appliedIssueIds: Array.isArray(state.draft.appliedIssueIds) ? [...state.draft.appliedIssueIds] : [],
    activeField,
    selectionStart: hasSelection ? activeEl.selectionStart : null,
    selectionEnd: hasSelection ? activeEl.selectionEnd : null
  };
}

function areSnapshotsContentEqual(a, b) {
  if (!a || !b) return false;
  if (
    a.clinicalContext !== b.clinicalContext ||
    a.findings !== b.findings ||
    a.impression !== b.impression
  ) {
    return false;
  }
  const aIds = a.appliedIssueIds || [];
  const bIds = b.appliedIssueIds || [];
  if (aIds.length !== bIds.length) return false;
  for (let i = 0; i < aIds.length; i += 1) {
    if (aIds[i] !== bIds[i]) return false;
  }
  return true;
}

function hasUncommittedHistoryChanges() {
  const currentEntry = state.history.stack[state.history.index];
  if (!currentEntry) return false;
  return !areSnapshotsContentEqual(currentEntry, {
    clinicalContext: state.draft.clinicalContext || '',
    findings: state.draft.findings || '',
    impression: state.draft.impression || '',
    appliedIssueIds: Array.isArray(state.draft.appliedIssueIds) ? state.draft.appliedIssueIds : []
  });
}

function canUndo() {
  return state.history.index > 0 || hasUncommittedHistoryChanges();
}

function canRedo() {
  return state.history.index >= 0 && state.history.index < state.history.stack.length - 1;
}

function updateHistoryButtons() {
  if (dom.btnUndo) dom.btnUndo.disabled = !canUndo();
  if (dom.btnRedo) dom.btnRedo.disabled = !canRedo();
}

function cancelPendingHistoryCommit() {
  if (state.history.timer) {
    clearTimeout(state.history.timer);
    state.history.timer = null;
  }
}

function resetHistory(preferredField = null) {
  cancelPendingHistoryCommit();
  state.history.stack = [captureHistorySnapshot(preferredField)];
  state.history.index = 0;
  updateHistoryButtons();
}

function clearAppliedIssuesInHistory() {
  for (const entry of state.history.stack) {
    entry.appliedIssueIds = [];
  }
  updateHistoryButtons();
}

function commitHistoryNow(preferredField = null) {
  cancelPendingHistoryCommit();
  const snap = captureHistorySnapshot(preferredField);
  const current = state.history.stack[state.history.index];

  if (current && areSnapshotsContentEqual(current, snap)) {
    updateHistoryButtons();
    return false;
  }

  if (state.history.index < state.history.stack.length - 1) {
    state.history.stack = state.history.stack.slice(0, state.history.index + 1);
  }

  state.history.stack.push(snap);
  if (state.history.stack.length > state.history.maxEntries) {
    state.history.stack.shift();
  }
  state.history.index = state.history.stack.length - 1;
  updateHistoryButtons();
  return true;
}

function scheduleHistoryCommit(fieldKey = null) {
  if (state.history.index < state.history.stack.length - 1) {
    state.history.stack = state.history.stack.slice(0, state.history.index + 1);
  }
  updateHistoryButtons();
  cancelPendingHistoryCommit();
  state.history.timer = setTimeout(() => {
    state.history.timer = null;
    commitHistoryNow(fieldKey);
  }, HISTORY_COMMIT_DELAY_MS);
}

function restoreHistorySnapshot(targetSnapshot, previousSnapshot) {
  state.draft.clinicalContext = targetSnapshot.clinicalContext;
  state.draft.findings = targetSnapshot.findings;
  state.draft.impression = targetSnapshot.impression;
  state.draft.appliedIssueIds = Array.isArray(targetSnapshot.appliedIssueIds)
    ? [...targetSnapshot.appliedIssueIds]
    : [];

  dom.clinicalContext.value = state.draft.clinicalContext;
  dom.findingsInput.value = state.draft.findings;
  dom.impressionInput.value = state.draft.impression;

  updateResolvedIssueCards();
  syncAppliedIssueCardsUI();
  updateIssueCounts();
  updateHistoryButtons();
  saveDraftNow();

  let focusField = null;
  if (previousSnapshot) {
    if (previousSnapshot.findings !== targetSnapshot.findings) {
      focusField = 'findings';
    } else if (previousSnapshot.impression !== targetSnapshot.impression) {
      focusField = 'impression';
    } else if (previousSnapshot.clinicalContext !== targetSnapshot.clinicalContext) {
      focusField = 'clinicalContext';
    }
  }
  if (!focusField) {
    focusField = targetSnapshot.activeField;
  }

  const targetEl = getFieldElement(focusField);
  if (targetEl) {
    targetEl.focus({ preventScroll: false });
    if (
      focusField === targetSnapshot.activeField &&
      typeof targetSnapshot.selectionStart === 'number' &&
      typeof targetSnapshot.selectionEnd === 'number'
    ) {
      const maxLen = targetEl.value.length;
      const start = Math.max(0, Math.min(targetSnapshot.selectionStart, maxLen));
      const end = Math.max(0, Math.min(targetSnapshot.selectionEnd, maxLen));
      targetEl.setSelectionRange(start, end);
    }
  }
}

function performUndo() {
  if (hasUncommittedHistoryChanges()) {
    commitHistoryNow();
  } else {
    cancelPendingHistoryCommit();
  }

  if (state.history.index <= 0) {
    updateHistoryButtons();
    return false;
  }

  const previousSnapshot = state.history.stack[state.history.index];
  state.history.index -= 1;
  const targetSnapshot = state.history.stack[state.history.index];
  restoreHistorySnapshot(targetSnapshot, previousSnapshot);
  return true;
}

function performRedo() {
  cancelPendingHistoryCommit();
  if (!canRedo()) {
    updateHistoryButtons();
    return false;
  }

  const previousSnapshot = state.history.stack[state.history.index];
  state.history.index += 1;
  const targetSnapshot = state.history.stack[state.history.index];
  restoreHistorySnapshot(targetSnapshot, previousSnapshot);
  return true;
}

function syncDraftToInputs() {
  dom.templateSelect.value = state.draft.templateId || 'ct_abdomen';
  dom.clinicalContext.value = state.draft.clinicalContext || '';
  dom.findingsInput.value = state.draft.findings || '';
  dom.impressionInput.value = state.draft.impression || '';

  updateChecklistBadge();

  if (state.draft.aiResult) {
    renderReviewResults(
      state.draft.aiResult,
      state.draft.lastUsage,
      state.draft.isDemo,
      state.draft.reviewRole || state.settings.reviewRole
    );
  } else {
    resetReviewPanelToEmpty();
  }
}

// ============================================================================
// HOLD QUEUE (Hàng đợi ca đang đọc dở)
// ============================================================================
function renderQueue() {
  dom.queueCountBadge.textContent = String(state.queue.length);

  if (state.queue.length === 0) {
    dom.queueList.innerHTML =
      '<div class="queue-empty">Chưa có ca nào trong hàng đợi. Bấm <strong>"Giữ ca / Ca mới"</strong> khi cần tạm chuyển sang đọc ca khác.</div>';
    return;
  }

  dom.queueList.innerHTML = state.queue
    .map((item) => {
      const tpl = getTemplateById(item.templateId);
      const title = (item.clinicalContext || '').trim() || '(Chưa nhập ngữ cảnh lâm sàng)';
      const snippet = (item.impression || item.findings || '').trim().slice(0, 60) || 'Chưa có nội dung';
      return `
        <div class="queue-item" data-queue-id="${escapeHtml(item.id)}" title="Bấm để mở lại ca này">
          <div class="queue-item-top">
            <span class="queue-item-mod">${escapeHtml(tpl.modalityBadge)}</span>
            <button type="button" class="queue-item-del" data-delete-queue="${escapeHtml(item.id)}" title="Xóa khỏi hàng đợi">✕</button>
          </div>
          <div class="queue-item-ctx">${escapeHtml(title)}</div>
          <div class="queue-item-meta">${escapeHtml(formatTimeShort(item.updatedAt))} • ${escapeHtml(snippet)}</div>
        </div>
      `;
    })
    .join('');
}

function holdCurrentCaseAndStartNew() {
  if (isDraftNonEmpty(state.draft)) {
    const snapshot = JSON.parse(JSON.stringify(state.draft));
    snapshot.updatedAt = Date.now();
    // Tránh trùng id nếu ca này từng được đưa vào hàng đợi
    state.queue = state.queue.filter((item) => item.id !== snapshot.id);
    state.queue.unshift(snapshot);
    saveQueue();
    renderQueue();
    showToast('Đã giữ ca hiện tại vào Hàng đợi và mở ca mới.');
  } else {
    showToast('Bản nháp hiện đang trống.', 'warning');
  }

  state.draft = createEmptyDraft(state.draft.templateId);
  saveDraftNow();
  syncDraftToInputs();
  resetHistory('clinicalContext');
  dom.clinicalContext.focus();
}

function switchToQueuedCase(caseId) {
  const idx = state.queue.findIndex((item) => item.id === caseId);
  if (idx === -1) return;

  const targetCase = state.queue.splice(idx, 1)[0];

  // Nếu ca đang mở có nội dung, tự động đưa lại vào đầu hàng đợi để không mất dữ liệu
  if (isDraftNonEmpty(state.draft)) {
    const currentSnapshot = JSON.parse(JSON.stringify(state.draft));
    currentSnapshot.updatedAt = Date.now();
    state.queue.unshift(currentSnapshot);
  }

  state.draft = {
    ...createEmptyDraft(),
    ...targetCase,
    dismissedIssueIds: Array.isArray(targetCase.dismissedIssueIds) ? targetCase.dismissedIssueIds : [],
    appliedIssueIds: Array.isArray(targetCase.appliedIssueIds) ? targetCase.appliedIssueIds : []
  };
  saveQueue();
  saveDraftNow();
  renderQueue();
  syncDraftToInputs();
  resetHistory();
  showToast('Đã chuyển sang ca từ Hàng đợi.');
}

function deleteQueuedCase(caseId) {
  state.queue = state.queue.filter((item) => item.id !== caseId);
  saveQueue();
  renderQueue();
}

// ============================================================================
// AI REVIEW EXECUTION & DEMO MODE
// ============================================================================
function setReviewViewState(view) {
  dom.reviewEmptyState.classList.toggle('hidden', view !== 'empty');
  dom.reviewLoadingState.classList.toggle('hidden', view !== 'loading');
  dom.reviewResults.classList.toggle('hidden', view !== 'results');
  if (view !== 'error') {
    dom.reviewErrorState.classList.add('hidden');
  }
}

function resetReviewPanelToEmpty() {
  state.flattenedIssues = [];
  state.issuesByGroup = { logic: [], terminology: [], missing: [] };
  dom.reviewStatusPill.textContent = 'Sẵn sàng';
  dom.reviewStatusPill.className = 'status-pill idle';
  dom.mobileIssueBadge.classList.add('hidden');
  dom.lastTokenText.textContent = 'Chưa có lượt duyệt';
  setReviewViewState('empty');
}

function updateStatsBar(lastUsage) {
  if (lastUsage) {
    const tokText = `${lastUsage.inputTokens.toLocaleString('vi-VN')} in / ${lastUsage.outputTokens.toLocaleString('vi-VN')} out`;
    dom.lastTokenText.textContent = `${lastUsage.modelLabel}: ${tokText} (~${formatVnd(lastUsage.costVnd)})`;
  }
  dom.sessionCostText.textContent = `Phiên: ${formatVnd(state.sessionStats.totalVnd)}`;
  dom.settingsSessionSummary.textContent = `${state.sessionStats.count} lượt • ${state.sessionStats.totalTokens.toLocaleString('vi-VN')} token • ${formatVnd(state.sessionStats.totalVnd)}`;
}

async function runAIReview() {
  if (state.isReviewing) return;

  const findings = dom.findingsInput.value.trim();
  const impression = dom.impressionInput.value.trim();

  if (!findings && !impression) {
    showToast('Vui lòng nhập nội dung Mô tả hoặc Kết luận trước khi rà soát.', 'warning');
    dom.findingsInput.focus();
    return;
  }

  const unfilledCount = countUnfilledHashesInDraft(findings, impression);
  if (unfilledCount > 0) {
    showToast(`Cảnh báo: Còn ${unfilledCount} vị trí dấu "#" chưa điền số!`, 'warning');
  }

  state.isReviewing = true;
  dom.btnReviewAI.disabled = true;
  dom.reviewErrorState.classList.add('hidden');
  setReviewViewState('loading');

  const isDeepSeek = state.settings.provider === 'deepseek';
  const activeGeminiModel = resolveGeminiModel(state.settings.geminiModel);
  const activeRole = resolveReviewRole(state.settings.reviewRole);
  const isSenior = activeRole === REVIEW_ROLES.SENIOR;
  const activeModelLabel = isDeepSeek
    ? 'DeepSeek Chat'
    : (MODEL_CATALOG[activeGeminiModel]?.label || activeGeminiModel);

  const tpl = getTemplateById(state.draft.templateId);
  dom.loadingTitle.textContent = `Đang rà soát (${isSenior ? 'Senior' : 'Junior'}) bằng ${activeModelLabel}...`;
  dom.loadingSubtitle.textContent = isSenior
    ? `Chế độ Senior • Rà soát nhanh chính tả, bố cục, quy cách đánh số, "đậm độ" & logic (${tpl.modalityBadge})`
    : `Chế độ Junior • Áp dụng checklist chuyên sâu ${tpl.name} (${tpl.gradingSystems.join(', ')})`;

  dom.reviewStatusPill.textContent = 'Đang phân tích...';
  dom.reviewStatusPill.className = 'status-pill loading';

  // Chuyển tab sang AI Rà soát trên màn hình điện thoại
  if (window.innerWidth <= 960) {
    setMobilePane('review');
  }

  if (state.abortController) {
    state.abortController.abort();
  }
  state.abortController = new AbortController();

  try {
    const { result, usage } = await reviewRadiologyReport({
      provider: state.settings.provider,
      geminiModel: activeGeminiModel,
      reviewRole: activeRole,
      geminiApiKey: state.settings.geminiApiKey,
      deepseekApiKey: state.settings.deepseekApiKey,
      usdToVnd: state.settings.usdToVnd,
      templateId: state.draft.templateId,
      customRules: state.settings.customRules,
      clinicalContext: state.draft.clinicalContext,
      findings: state.draft.findings,
      impression: state.draft.impression,
      signal: state.abortController.signal
    });

    state.sessionStats.count += 1;
    state.sessionStats.totalTokens += usage.totalTokens;
    state.sessionStats.totalVnd += usage.costVnd;
    saveStats();

    state.draft.aiResult = result;
    state.draft.lastUsage = usage;
    state.draft.reviewRole = activeRole;
    state.draft.isDemo = false;
    state.draft.dismissedIssueIds = [];
    state.draft.appliedIssueIds = [];
    clearAppliedIssuesInHistory();
    saveDraftNow();

    renderReviewResults(result, usage, false, activeRole);
    showToast(`Hoàn tất rà soát AI (chế độ ${isSenior ? 'Senior' : 'Junior'})!`);
  } catch (err) {
    if (err.name === 'AbortError') return;
    dom.reviewErrorMessage.textContent = err.message || 'Đã xảy ra lỗi khi gọi API.';
    dom.reviewErrorState.classList.remove('hidden');
    dom.reviewStatusPill.textContent = 'Lỗi API';
    dom.reviewStatusPill.className = 'status-pill error';
    setReviewViewState(state.draft.aiResult ? 'results' : 'empty');
  } finally {
    state.isReviewing = false;
    dom.btnReviewAI.disabled = false;
    state.abortController = null;
  }
}

/**
 * Chạy thử giao diện 4 thẻ + bôi đen cụm từ lỗi với ca mẫu mà không cần API Key.
 */
function runDemoSimulation() {
  // Nếu ô soạn thảo đang trống hoặc khác ca mẫu, tự nạp ca mẫu để exact_quote khớp 100%
  const matchesSample =
    dom.findingsInput.value.includes('khối giảm âm') &&
    dom.impressionInput.value.includes('Khối u gan trái');

  if (!matchesSample) {
    loadSampleErrorCase(true);
  }

  const activeRole = resolveReviewRole(state.settings.reviewRole);
  const isSenior = activeRole === REVIEW_ROLES.SENIOR;

  const demoUsage = {
    model: 'demo',
    modelLabel: isSenior ? 'Mô phỏng Senior' : 'Mô phỏng Junior',
    inputTokens: isSenior ? 560 : 980,
    outputTokens: isSenior ? 390 : 640,
    totalTokens: isSenior ? 950 : 1620,
    costVnd: 0
  };

  const demoSource = isSenior ? DEMO_REVIEW_RESULT_SENIOR : DEMO_REVIEW_RESULT;
  state.draft.aiResult = JSON.parse(JSON.stringify(demoSource));
  state.draft.lastUsage = demoUsage;
  state.draft.reviewRole = activeRole;
  state.draft.isDemo = true;
  state.draft.dismissedIssueIds = [];
  state.draft.appliedIssueIds = [];
  clearAppliedIssuesInHistory();
  saveDraftNow();

  dom.reviewErrorState.classList.add('hidden');
  renderReviewResults(state.draft.aiResult, demoUsage, true, activeRole);
  showToast(`Đã tải kết quả mô phỏng (${isSenior ? 'Senior' : 'Junior'})! Bấm Apply trên từng lỗi để sửa nhanh bản nháp.`);

  if (window.innerWidth <= 960) {
    setMobilePane('review');
  }
}

// ============================================================================
// RENDER 4 AI CARDS & ONE-CLICK APPLY / CHECKBOX DISMISSAL
// ============================================================================
function isIssueDismissed(issueId) {
  return Array.isArray(state.draft.dismissedIssueIds) && state.draft.dismissedIssueIds.includes(issueId);
}

function isIssueApplied(issueId) {
  return Array.isArray(state.draft.appliedIssueIds) && state.draft.appliedIssueIds.includes(issueId);
}

function getApplicableEdit(issue) {
  if (!issue) return null;
  let text = typeof issue.replacement_text === 'string' ? issue.replacement_text.trim() : '';
  let action = issue.edit_action === 'append' ? 'append' : 'replace';
  let targetSection =
    issue.target_section === 'impression' || issue.target_section === 'findings'
      ? issue.target_section
      : (issue.section === 'impression' ? 'impression' : 'findings');

  // Fallback an toàn cho kết quả đã lưu trước đó chưa có trường replacement_text
  if (!text && typeof issue.suggestion === 'string') {
    const quotedMatch = issue.suggestion.match(/(?:sửa|đổi)\s+thành\s*:?\s*[“"]([^”"]+)[”"]/i);
    if (quotedMatch && quotedMatch[1]) {
      text = quotedMatch[1].trim();
      action = 'replace';
      targetSection = issue.section === 'impression' ? 'impression' : 'findings';
    } else {
      const appendMatch = issue.suggestion.match(/bổ\s+sung\s+[“"]([^”"]+)[”"]\s+vào\s+phần\s+(kết\s+luận|mô\s+tả)/i);
      if (appendMatch && appendMatch[1]) {
        text = `- ${appendMatch[1].trim()}`;
        action = 'append';
        targetSection = /kết\s+luận/i.test(appendMatch[2]) ? 'impression' : 'findings';
      }
    }
  }

  if (!text) return null;
  if (action === 'replace' && !issue.exact_quote) {
    action = 'append';
  }
  return { action, targetSection, text };
}

function syncAppliedIssueCardsUI() {
  for (const issue of state.flattenedIssues) {
    const applied = isIssueApplied(issue.id);
    const escId = CSS.escape(issue.id);
    const cardEl = dom.reviewResults.querySelector(`.issue-item[data-issue-id="${escId}"]`);
    const applyBtn = dom.reviewResults.querySelector(`[data-apply-issue="${escId}"]`);
    if (cardEl) {
      cardEl.classList.toggle('applied', applied);
    }
    if (applyBtn) {
      applyBtn.classList.toggle('applied', applied);
      applyBtn.disabled = applied;
      applyBtn.textContent = applied ? '✓ Đã áp dụng' : 'Apply';
      applyBtn.title = applied
        ? 'Đã áp dụng gợi ý này vào bản nháp'
        : 'Đồng ý và sửa ngay bản nháp theo gợi ý của AI';
    }
  }
}

function applyIssueSuggestion(issue) {
  if (!issue) return;
  if (isIssueApplied(issue.id)) {
    showToast('Gợi ý này đã được áp dụng trước đó.', 'warning');
    return;
  }

  const edit = getApplicableEdit(issue);
  if (!edit) {
    showToast('Lỗi này chưa có đoạn sửa tự động, vui lòng chỉnh sửa trực tiếp trong bản nháp.', 'warning');
    return;
  }

  const fieldKey = edit.targetSection === 'impression' ? 'impression' : 'findings';
  const textarea = getTextareaForSection(fieldKey);
  const currentText = textarea.value || '';

  let nextText = currentText;
  let highlightStart = 0;
  let highlightEnd = 0;

  if (edit.action === 'replace') {
    const range = findQuoteRange(currentText, issue.exact_quote);
    if (!range) {
      showToast('Không tìm thấy cụm từ gốc trong bản nháp (có thể bạn đã chỉnh sửa trước đó).', 'warning');
      textarea.focus();
      return;
    }
    nextText = currentText.slice(0, range.start) + edit.text + currentText.slice(range.end);
    highlightStart = range.start;
    highlightEnd = range.start + edit.text.length;
  } else {
    const trimmed = currentText.replace(/\s+$/, '');
    if (!trimmed) {
      nextText = edit.text;
      highlightStart = 0;
      highlightEnd = edit.text.length;
    } else {
      nextText = `${trimmed}\n${edit.text}`;
      highlightStart = trimmed.length + 1;
      highlightEnd = nextText.length;
    }
  }

  commitHistoryNow();

  state.draft[fieldKey] = nextText;
  textarea.value = nextText;

  const appliedSet = new Set(Array.isArray(state.draft.appliedIssueIds) ? state.draft.appliedIssueIds : []);
  appliedSet.add(issue.id);
  state.draft.appliedIssueIds = Array.from(appliedSet);

  updateResolvedIssueCards();
  syncAppliedIssueCardsUI();
  updateIssueCounts();
  saveDraftNow();

  if (window.innerWidth > 960) {
    selectRangeInTextarea(textarea, highlightStart, highlightEnd);
  }

  commitHistoryNow(fieldKey);

  const sectionName = fieldKey === 'impression' ? 'Kết luận' : 'Mô tả';
  showToast(`Đã áp dụng gợi ý vào phần ${sectionName}.`);
}

function toggleIssueDismissed(issueId, dismissed) {
  const set = new Set(Array.isArray(state.draft.dismissedIssueIds) ? state.draft.dismissedIssueIds : []);
  if (dismissed) {
    set.add(issueId);
  } else {
    set.delete(issueId);
  }
  state.draft.dismissedIssueIds = Array.from(set);
  scheduleSaveDraft();

  const cardEl = dom.reviewResults.querySelector(`.issue-item[data-issue-id="${CSS.escape(issueId)}"]`);
  const badgeEl = dom.reviewResults.querySelector(`[data-dismissed-badge="${CSS.escape(issueId)}"]`);
  if (cardEl) {
    cardEl.classList.toggle('dismissed', dismissed);
  }
  if (badgeEl) {
    badgeEl.classList.toggle('hidden', !dismissed);
  }

  updateIssueCounts();
}

function updateIssueCounts() {
  const groups = [
    { items: state.issuesByGroup.logic, countEl: dom.countLogic },
    { items: state.issuesByGroup.terminology, countEl: dom.countTerminology },
    { items: state.issuesByGroup.missing, countEl: dom.countMissing }
  ];

  let totalRemaining = 0;

  for (const { items, countEl } of groups) {
    const total = items.length;
    const remainingItems = items.filter((i) => !isIssueDismissed(i.id) && !isIssueApplied(i.id));
    const remaining = remainingItems.length;
    totalRemaining += remaining;

    countEl.textContent = remaining === total ? String(total) : `${remaining}/${total}`;
    countEl.classList.toggle(
      'has-high',
      remainingItems.some((i) => i.severity === 'high')
    );
  }

  dom.mobileIssueBadge.textContent = String(totalRemaining);
  dom.mobileIssueBadge.classList.toggle('hidden', totalRemaining === 0);
}

function renderReviewResults(result, usage, isDemo = false, reviewRole = state.draft.reviewRole || state.settings.reviewRole) {
  setReviewViewState('results');
  const activeRole = resolveReviewRole(reviewRole);
  const isSenior = activeRole === REVIEW_ROLES.SENIOR;
  syncReviewCardTitles(activeRole);

  // Gắn ID ổn định cho từng mục lỗi để lưu trạng thái checkbox & liên kết bôi đen
  const withIds = (list, prefix) =>
    (list || []).map((item, idx) => ({
      ...item,
      id: `${prefix}_${idx}`
    }));

  const logicItems = withIds(result.logic_errors, 'logic');
  const termItems = withIds(result.terminology_and_grading, 'term');
  const missingItems = withIds(result.missing_details, 'missing');

  state.issuesByGroup = {
    logic: logicItems,
    terminology: termItems,
    missing: missingItems
  };
  state.flattenedIssues = [...logicItems, ...termItems, ...missingItems];

  const totalIssues = state.flattenedIssues.length;
  const highCount = state.flattenedIssues.filter((i) => i.severity === 'high').length;

  dom.reviewStatusPill.textContent = isDemo
    ? `Mô phỏng (${totalIssues} lưu ý)`
    : highCount > 0
      ? `${highCount} lỗi nghiêm trọng`
      : totalIssues > 0
        ? `${totalIssues} gợi ý`
        : 'Đạt chuẩn';
  dom.reviewStatusPill.className = isDemo
    ? 'status-pill demo'
    : highCount > 0
      ? 'status-pill error'
      : 'status-pill done';

  updateStatsBar(usage);

  // Summary Banner
  dom.reviewSummaryBanner.textContent = result.summary || 'Đã hoàn tất rà soát bản nháp.';

  // Render Cards 1, 2, 3
  renderIssueCardList(dom.listLogic, logicItems, 'Không phát hiện lỗi logic hay mâu thuẫn Mô tả – Kết luận.');
  renderIssueCardList(
    dom.listTerminology,
    termItems,
    isSenior
      ? 'Không phát hiện lỗi chính tả, thuật ngữ hay quy cách dấu "#".'
      : 'Thuật ngữ phương tiện phù hợp, không có gợi ý phân độ bổ sung.'
  );
  renderIssueCardList(
    dom.listMissing,
    missingItems,
    isSenior
      ? 'Bố cục trình bày và quy cách đánh số đã gọn gàng, nhất quán.'
      : 'Các chi tiết chuyên môn cơ bản đã tương đối đầy đủ.'
  );

  updateIssueCounts();
  updateResolvedIssueCards();

  // Render Card 4: Revised Complete Report (tô nổi các thẻ [cần bổ sung ...])
  const formatRevisedHtml = (text) => {
    const escaped = escapeHtml(text || '(Trống)');
    return escaped.replace(
      /(\[cần bổ sung[^\]]*\])/gi,
      '<span class="missing-token-tag">$1</span>'
    );
  };

  dom.revisedFindings.innerHTML = formatRevisedHtml(result.revised_report?.findings);
  dom.revisedImpression.innerHTML = formatRevisedHtml(result.revised_report?.impression);
}

function renderIssueCardList(containerEl, items, emptyText) {
  if (items.length === 0) {
    containerEl.innerHTML = `<div class="issue-empty">✓ ${escapeHtml(emptyText)}</div>`;
    return;
  }

  const sevLabels = {
    high: 'Nghiêm trọng',
    medium: 'Cần lưu ý',
    info: 'Gợi ý'
  };

  const issueById = new Map(items.map((item) => [item.id, item]));

  containerEl.innerHTML = items
    .map((item) => {
      const secLabel = item.section === 'impression' ? 'Kết luận' : 'Mô tả';
      const dismissed = isIssueDismissed(item.id);
      const applied = isIssueApplied(item.id);
      const edit = getApplicableEdit(item);
      const quoteHtml = item.exact_quote
        ? `<div class="issue-quote">“${escapeHtml(item.exact_quote)}”</div>`
        : '';

      const applyBtnHtml = edit
        ? `<button
            type="button"
            class="btn-apply-issue${applied ? ' applied' : ''}"
            data-apply-issue="${escapeHtml(item.id)}"
            title="${applied ? 'Đã áp dụng gợi ý này vào bản nháp' : 'Đồng ý và sửa ngay bản nháp theo gợi ý của AI'}"
            ${applied ? 'disabled' : ''}
          >${applied ? '✓ Đã áp dụng' : 'Apply'}</button>`
        : '';

      const previewLabel = edit
        ? edit.action === 'append'
          ? (edit.targetSection === 'impression' ? 'Thêm vào Kết luận:' : 'Thêm vào Mô tả:')
          : 'Sửa thành:'
        : '';
      const replacementHtml = edit
        ? `<div class="issue-replacement"><span class="issue-replacement-label">${escapeHtml(previewLabel)}</span>${escapeHtml(edit.text)}</div>`
        : '';

      return `
        <div
          class="issue-item sev-${escapeHtml(item.severity)}${dismissed ? ' dismissed' : ''}${applied ? ' applied' : ''}"
          data-issue-id="${escapeHtml(item.id)}"
          data-section="${escapeHtml(item.section)}"
          tabindex="0"
        >
          <label class="issue-check-wrap" title="Đánh dấu đã xem / không cần quan tâm nữa">
            <input
              type="checkbox"
              class="issue-checkbox"
              data-check-issue="${escapeHtml(item.id)}"
              aria-label="Đánh dấu đã xem lỗi này"
              ${dismissed ? 'checked' : ''}
            />
          </label>
          <div class="issue-content">
            <div class="issue-meta-row">
              <div class="issue-badges">
                <span class="badge-sev ${escapeHtml(item.severity)}">${escapeHtml(sevLabels[item.severity] || 'Lưu ý')}</span>
                <span class="badge-sec">${escapeHtml(secLabel)}</span>
                <span class="badge-dismissed${dismissed ? '' : ' hidden'}" data-dismissed-badge="${escapeHtml(item.id)}">Đã xem</span>
                <span class="badge-resolved hidden" data-resolved-badge="${escapeHtml(item.id)}">Đã chỉnh sửa</span>
              </div>
              ${applyBtnHtml}
            </div>
            ${quoteHtml}
            <p class="issue-desc">${escapeHtml(item.issue)}</p>
            ${item.suggestion ? `<p class="issue-suggestion"><strong>Gợi ý:</strong> ${escapeHtml(item.suggestion)}</p>` : ''}
            ${replacementHtml}
          </div>
        </div>
      `;
    })
    .join('');

  // Gắn tương tác Checkbox, nút Apply & định vị nhanh trên từng thẻ lỗi
  containerEl.querySelectorAll('.issue-item').forEach((cardEl) => {
    const issueId = cardEl.dataset.issueId;
    const issue = issueById.get(issueId);
    const checkWrap = cardEl.querySelector('.issue-check-wrap');
    const checkbox = cardEl.querySelector('.issue-checkbox');
    const applyBtn = cardEl.querySelector('.btn-apply-issue');

    if (checkWrap) {
      checkWrap.addEventListener('click', (e) => {
        e.stopPropagation();
      });
    }

    if (checkbox) {
      checkbox.addEventListener('change', (e) => {
        e.stopPropagation();
        toggleIssueDismissed(issueId, checkbox.checked);
      });
    }

    if (applyBtn) {
      applyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        applyIssueSuggestion(issue);
      });
    }

    const activateCard = () => {
      if (window.innerWidth <= 960) {
        setMobilePane('editor');
      }
      selectIssueInEditor(issue);
    };

    cardEl.addEventListener('click', activateCard);
    cardEl.addEventListener('keydown', (e) => {
      if (e.target === checkbox || e.target === applyBtn) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activateCard();
      }
    });
  });
}

/**
 * Gắn nhãn "Đã chỉnh sửa" cho các thẻ lỗi được chỉnh tay (không qua nút Apply) khi exact_quote không còn trong bản nháp.
 */
function updateResolvedIssueCards() {
  for (const issue of state.flattenedIssues) {
    if (!issue.exact_quote) continue;
    const badgeEl = dom.reviewResults.querySelector(`[data-resolved-badge="${CSS.escape(issue.id)}"]`);
    if (!badgeEl) continue;
    if (isIssueApplied(issue.id)) {
      badgeEl.classList.add('hidden');
      continue;
    }
    const textarea = getTextareaForSection(issue.section);
    const isStillPresent = Boolean(findQuoteRange(textarea.value || '', issue.exact_quote));
    badgeEl.classList.toggle('hidden', isStillPresent);
  }
}

// ============================================================================
// TEMPLATE & SAMPLE ACTIONS
// ============================================================================
function applySelectedTemplate() {
  const tpl = getTemplateById(dom.templateSelect.value);
  if (isDraftNonEmpty(state.draft)) {
    const ok = window.confirm(
      `Thay thế nội dung hiện tại bằng mẫu "${tpl.name}"?\n(Nếu muốn giữ lại ca đang đọc, hãy bấm Hủy và chọn "Giữ ca / Ca mới" trước.)`
    );
    if (!ok) return;
  }

  commitHistoryNow();

  state.draft.templateId = tpl.id;
  state.draft.clinicalContext = tpl.defaultContext;
  state.draft.findings = tpl.findings;
  state.draft.impression = tpl.impression;
  state.draft.aiResult = null;
  state.draft.lastUsage = null;
  state.draft.isDemo = false;
  state.draft.dismissedIssueIds = [];
  state.draft.appliedIssueIds = [];

  saveDraftNow();
  syncDraftToInputs();
  commitHistoryNow('findings');
  showToast(`Đã nạp mẫu ${tpl.name}.`);
}

function loadSampleErrorCase(silent = false) {
  commitHistoryNow();

  state.draft.templateId = SAMPLE_ERROR_CASE.templateId;
  state.draft.clinicalContext = SAMPLE_ERROR_CASE.clinicalContext;
  state.draft.findings = SAMPLE_ERROR_CASE.findings;
  state.draft.impression = SAMPLE_ERROR_CASE.impression;
  state.draft.aiResult = null;
  state.draft.lastUsage = null;
  state.draft.isDemo = false;
  state.draft.dismissedIssueIds = [];
  state.draft.appliedIssueIds = [];

  saveDraftNow();
  syncDraftToInputs();
  commitHistoryNow('findings');

  if (window.innerWidth <= 960) {
    setMobilePane('editor');
  }

  if (!silent) {
    showToast('Đã tải ca mẫu CT bụng có sẵn lỗi! Nhấn Ctrl+Enter để rà soát AI (hoặc "Chạy thử mô phỏng").');
  }
}

function applyRevisedReportToDraft() {
  const revised = state.draft.aiResult?.revised_report;
  if (!revised || (!revised.findings && !revised.impression)) {
    showToast('Không có nội dung đề xuất để áp dụng.', 'warning');
    return;
  }

  // Lưu trạng thái trước khi áp dụng để cho phép hoàn tác / làm lại
  commitHistoryNow();

  state.draft.findings = revised.findings || state.draft.findings;
  state.draft.impression = revised.impression || state.draft.impression;

  dom.findingsInput.value = state.draft.findings;
  dom.impressionInput.value = state.draft.impression;
  updateResolvedIssueCards();
  saveDraftNow();
  commitHistoryNow('findings');

  if (window.innerWidth <= 960) {
    setMobilePane('editor');
  }
  showToast('Đã áp dụng bản đề xuất vào trình soạn thảo. Kiểm tra các mục [cần bổ sung ...] nếu có!');
}

async function copyRevisedForRIS() {
  const revised = state.draft.aiResult?.revised_report;
  if (!revised) return;
  const formatted = `MÔ TẢ:\n${revised.findings || ''}\n\nKẾT LUẬN:\n${revised.impression || ''}`.trim();
  try {
    await copyTextToClipboard(formatted);
    const unfilledCount = countUnfilledHashesInDraft(revised.findings, revised.impression);
    if (unfilledCount > 0) {
      showToast(`Cảnh báo: Bản đề xuất còn ${unfilledCount} vị trí dấu "#" chưa điền số! (Đã copy)`, 'warning');
    } else {
      showToast('Đã copy bản đề xuất chuẩn định dạng RIS/HIS!');
    }
  } catch {
    showToast('Không thể truy cập clipboard trình duyệt.', 'error');
  }
}

async function copyCurrentDraft() {
  const f = dom.findingsInput.value.trim();
  const i = dom.impressionInput.value.trim();
  if (!f && !i) {
    showToast('Bản nháp đang trống.', 'warning');
    return;
  }
  const formatted = `MÔ TẢ:\n${f}\n\nKẾT LUẬN:\n${i}`.trim();
  try {
    await copyTextToClipboard(formatted);
    const unfilledCount = countUnfilledHashesInDraft(f, i);
    if (unfilledCount > 0) {
      showToast(`Cảnh báo: Bản nháp còn ${unfilledCount} vị trí dấu "#" chưa điền số! (Đã copy)`, 'warning');
    } else {
      showToast('Đã copy bản nháp hiện tại!');
    }
  } catch {
    showToast('Không thể copy vào clipboard.', 'error');
  }
}

// ============================================================================
// SETTINGS MODAL & ABBREVIATIONS MANAGER
// ============================================================================
function openSettingsModal(initialTab = 'api') {
  // Đổ dữ liệu cài đặt hiện tại vào form
  const activeRole = resolveReviewRole(state.settings.reviewRole);
  dom.reviewRoleRadios.forEach((radio) => {
    radio.checked = radio.value === activeRole;
  });
  dom.providerRadios.forEach((radio) => {
    radio.checked = radio.value === state.settings.provider;
  });
  dom.geminiModelSelect.value = resolveGeminiModel(state.settings.geminiModel);
  dom.geminiApiKey.value = state.settings.geminiApiKey || '';
  dom.deepseekApiKey.value = state.settings.deepseekApiKey || '';
  dom.usdToVndRate.value = state.settings.usdToVnd || 25500;
  dom.customRulesInput.value = state.settings.customRules || '';

  updateStatsBar(state.draft.lastUsage);
  renderAbbreviationsTable();
  switchSettingsTab(initialTab);
  dom.settingsModal.classList.remove('hidden');
}

function closeSettingsModal() {
  dom.settingsModal.classList.add('hidden');
}

function switchSettingsTab(tabName) {
  dom.settingsTabs.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.settingsTab === tabName);
  });
  dom.settingsPanels.forEach((panel) => {
    panel.classList.toggle('active', panel.dataset.settingsPanel === tabName);
  });
}

function saveSettingsFromModal() {
  const selectedRole = Array.from(dom.reviewRoleRadios).find((r) => r.checked)?.value || DEFAULT_REVIEW_ROLE;
  const selectedProvider = Array.from(dom.providerRadios).find((r) => r.checked)?.value || 'gemini';
  state.settings.reviewRole = resolveReviewRole(selectedRole);
  state.settings.provider = selectedProvider;
  state.settings.geminiModel = resolveGeminiModel(dom.geminiModelSelect.value);
  state.settings.geminiApiKey = dom.geminiApiKey.value.trim();
  state.settings.deepseekApiKey = dom.deepseekApiKey.value.trim();
  state.settings.usdToVnd = Math.max(15000, Number(dom.usdToVndRate.value) || 25500);
  state.settings.customRules = dom.customRulesInput.value;

  saveSettings();
  renderReviewRoleControls();
  renderProviderControls();
  closeSettingsModal();
  showToast('Đã lưu cài đặt thành công.');
}

function renderAbbreviationsTable() {
  const entries = Object.entries(state.abbreviations).sort((a, b) => a[0].localeCompare(b[0]));
  if (entries.length === 0) {
    dom.abbrTableBody.innerHTML = '<tr><td colspan="3" class="muted">Chưa có phím gõ tắt nào.</td></tr>';
    return;
  }

  dom.abbrTableBody.innerHTML = entries
    .map(
      ([key, val]) => `
        <tr>
          <td><span class="abbr-key-pill">${escapeHtml(key)}</span></td>
          <td>${escapeHtml(val)}</td>
          <td class="col-action">
            <button type="button" class="btn btn-ghost btn-xs" data-del-abbr="${escapeHtml(key)}" title="Xóa phím tắt ${escapeHtml(key)}">✕</button>
          </td>
        </tr>
      `
    )
    .join('');
}

function addAbbreviationFromInput() {
  const rawKey = dom.newAbbrKey.value.trim().toLowerCase();
  const rawVal = dom.newAbbrValue.value.trim();

  if (!rawKey || !/^[a-z0-9_]+$/.test(rawKey)) {
    showToast('Phím tắt chỉ nên gồm chữ cái không dấu, số hoặc gạch dưới (không có khoảng trắng).', 'warning');
    dom.newAbbrKey.focus();
    return;
  }
  if (!rawVal) {
    showToast('Vui lòng nhập nội dung bung từ.', 'warning');
    dom.newAbbrValue.focus();
    return;
  }

  state.abbreviations[rawKey] = rawVal;
  saveAbbreviations(state.abbreviations);
  renderAbbreviationsTable();
  dom.newAbbrKey.value = '';
  dom.newAbbrValue.value = '';
  dom.newAbbrKey.focus();
  showToast(`Đã thêm phím tắt "${rawKey}" → "${rawVal}".`);
}

// ============================================================================
// CHECKLIST MODAL & MOBILE TABS
// ============================================================================
function openChecklistModal() {
  const tpl = getTemplateById(state.draft.templateId);
  const isSenior = resolveReviewRole(state.settings.reviewRole) === REVIEW_ROLES.SENIOR;
  const seniorNoteHtml = isSenior
    ? '<p class="muted" style="margin:0 0 12px;padding:8px 10px;border-radius:6px;background:var(--bg-elevated);border:1px solid var(--border-subtle);">Bạn đang ở <strong>chế độ Senior</strong>: checklist chuyên khoa bên dưới <em>không</em> được gửi kèm AI (AI chỉ soát chính tả, bố cục, đánh số, "đậm độ" &amp; logic). Chuyển sang <strong>Junior</strong> nếu muốn nhận tư vấn chuyên môn sâu.</p>'
    : '';
  dom.checklistModalTitle.textContent = `Checklist động — ${tpl.name}`;
  dom.checklistModalBody.innerHTML = `
    ${seniorNoteHtml}
    <div class="checklist-detail-group">
      <h4>Bảng phân độ chuẩn áp dụng</h4>
      <ul>
        ${tpl.gradingSystems.map((g) => `<li><strong>${escapeHtml(g)}</strong></li>`).join('')}
      </ul>
    </div>
    <div class="checklist-detail-group">
      <h4>Tiêu chí rà soát chuyên khoa &amp; Điểm mù giải phẫu</h4>
      <ul>
        ${tpl.checklistItems.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
      </ul>
    </div>
  `;
  dom.checklistModal.classList.remove('hidden');
}

function closeChecklistModal() {
  dom.checklistModal.classList.add('hidden');
}

function setMobilePane(pane) {
  dom.workspace.dataset.activeMobilePane = pane;
  dom.mobileTabs.forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.mobilePane === pane);
  });
}

// ============================================================================
// EVENT BINDING
// ============================================================================
function bindEvents() {
  // Template selector & checklist
  dom.templateSelect.addEventListener('change', () => {
    state.draft.templateId = dom.templateSelect.value;
    updateChecklistBadge();
    scheduleSaveDraft();
  });
  dom.btnApplyTemplate.addEventListener('click', applySelectedTemplate);
  dom.btnViewChecklist.addEventListener('click', openChecklistModal);
  dom.btnCloseChecklist.addEventListener('click', closeChecklistModal);
  dom.btnCloseChecklistFooter.addEventListener('click', closeChecklistModal);
  dom.checklistModal.addEventListener('click', (e) => {
    if (e.target === dom.checklistModal) closeChecklistModal();
  });

  // Review Mode Switcher: Junior vs Senior
  dom.btnRoleJunior.addEventListener('click', () => {
    state.settings.reviewRole = REVIEW_ROLES.JUNIOR;
    saveSettings();
    renderReviewRoleControls();
    showToast('Đã chuyển sang chế độ Junior (rà soát chuyên môn sâu & phân độ).');
  });
  dom.btnRoleSenior.addEventListener('click', () => {
    state.settings.reviewRole = REVIEW_ROLES.SENIOR;
    saveSettings();
    renderReviewRoleControls();
    showToast('Đã chuyển sang chế độ Senior (chỉ soát chính tả, bố cục, đánh số & logic).');
  });

  // Quick Gemini Model Switcher
  dom.btnModeHydrogen.addEventListener('click', () => {
    state.settings.geminiModel = GEMINI_MODELS.HYDROGEN;
    saveSettings();
    renderProviderControls();
    showToast('Đã chọn model: Gemini 4 Hydrogen (gemini-4-hydrogen)');
  });
  dom.btnModeFlash.addEventListener('click', () => {
    state.settings.geminiModel = GEMINI_MODELS.FLASH;
    saveSettings();
    renderProviderControls();
    showToast('Đã chọn model: Gemini 3.8 Flash (gemini-3.8-flash)');
  });
  dom.btnModeFlashLite.addEventListener('click', () => {
    state.settings.geminiModel = GEMINI_MODELS.FLASH_LITE;
    saveSettings();
    renderProviderControls();
    showToast('Đã chọn model: Gemini 3.5 Flash-Lite (gemini-3.5-flash-lite)');
  });
  dom.deepseekActiveBadge.addEventListener('click', () => openSettingsModal('api'));

  // Theme toggle
  dom.btnThemeToggle.addEventListener('click', () => {
    state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
    saveSettings();
    applyTheme();
  });

  // Hold Queue
  dom.btnToggleQueue.addEventListener('click', () => {
    dom.queueBar.classList.toggle('hidden');
  });
  dom.btnCloseQueue.addEventListener('click', () => {
    dom.queueBar.classList.add('hidden');
  });
  dom.btnHoldCase.addEventListener('click', holdCurrentCaseAndStartNew);
  dom.btnHoldAndNew.addEventListener('click', holdCurrentCaseAndStartNew);
  dom.queueList.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-delete-queue]');
    if (delBtn) {
      e.stopPropagation();
      deleteQueuedCase(delBtn.dataset.deleteQueue);
      return;
    }
    const itemEl = e.target.closest('[data-queue-id]');
    if (itemEl) {
      switchToQueuedCase(itemEl.dataset.queueId);
    }
  });

  // Mobile Tabs
  dom.mobileTabs.forEach((tab) => {
    tab.addEventListener('click', () => setMobilePane(tab.dataset.mobilePane));
  });

  // Editor inputs, undo/redo history & auto-save
  const DISCRETE_INPUT_TYPES = new Set([
    'insertFromPaste',
    'deleteByCut',
    'insertFromDrop',
    'deleteByDrag',
    'insertLineBreak',
    'insertParagraph'
  ]);

  const bindEditableField = (el, fieldKey, { isTextarea = false } = {}) => {
    el.addEventListener('compositionstart', () => {
      state.history.isComposing = true;
    });

    el.addEventListener('compositionend', () => {
      state.history.isComposing = false;
      state.draft[fieldKey] = el.value;
      if (isTextarea) updateResolvedIssueCards();
      scheduleSaveDraft();
      scheduleHistoryCommit(fieldKey);
    });

    el.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'historyUndo') {
        e.preventDefault();
        performUndo();
        return;
      }
      if (e.inputType === 'historyRedo') {
        e.preventDefault();
        performRedo();
        return;
      }
      if (DISCRETE_INPUT_TYPES.has(e.inputType)) {
        commitHistoryNow(fieldKey);
      }
    });

    el.addEventListener('input', (e) => {
      state.draft[fieldKey] = el.value;
      if (isTextarea) updateResolvedIssueCards();
      scheduleSaveDraft();

      if (e.isComposing || state.history.isComposing) return;

      if (DISCRETE_INPUT_TYPES.has(e.inputType)) {
        commitHistoryNow(fieldKey);
      } else {
        scheduleHistoryCommit(fieldKey);
      }
    });

    el.addEventListener('blur', () => {
      if (!state.history.isComposing) {
        commitHistoryNow(fieldKey);
      }
    });

    if (isTextarea) {
      // Bung phím gõ tắt khi nhấn Space hoặc Tab
      el.addEventListener('keydown', (e) => {
        if (e.key === ' ' || e.key === 'Tab') {
          const res = tryExpandAbbreviation(el, e.key, state.abbreviations, () => {
            commitHistoryNow(fieldKey);
          });
          if (res.expanded) {
            e.preventDefault();
            commitHistoryNow(fieldKey);
          }
        }
      });
    }
  };

  bindEditableField(dom.clinicalContext, 'clinicalContext');
  bindEditableField(dom.findingsInput, 'findings', { isTextarea: true });
  bindEditableField(dom.impressionInput, 'impression', { isTextarea: true });

  // Editor toolbar buttons
  dom.btnLoadSample.addEventListener('click', () => loadSampleErrorCase(false));
  dom.btnClearEditor.addEventListener('click', () => {
    if (!isDraftNonEmpty(state.draft)) return;
    if (!window.confirm('Xóa trắng nội dung ca hiện tại?')) return;
    commitHistoryNow();
    state.draft = createEmptyDraft(state.draft.templateId);
    saveDraftNow();
    syncDraftToInputs();
    commitHistoryNow('findings');
  });

  dom.btnCopyDraft.addEventListener('click', copyCurrentDraft);
  dom.btnUndo.addEventListener('click', performUndo);
  dom.btnRedo.addEventListener('click', performRedo);
  dom.btnReviewAI.addEventListener('click', runAIReview);

  // Right pane action buttons
  dom.btnEmptyOpenSettings.addEventListener('click', () => openSettingsModal('api'));
  dom.btnErrorOpenSettings.addEventListener('click', () => openSettingsModal('api'));
  dom.btnRunDemoReview.addEventListener('click', runDemoSimulation);
  dom.btnErrorRunDemo.addEventListener('click', runDemoSimulation);
  dom.btnDismissError.addEventListener('click', () => dom.reviewErrorState.classList.add('hidden'));
  dom.btnCopyRIS.addEventListener('click', copyRevisedForRIS);
  dom.btnApplyRevised.addEventListener('click', applyRevisedReportToDraft);

  // Settings Modal
  dom.btnOpenSettings.addEventListener('click', () => openSettingsModal('api'));
  dom.btnCloseSettings.addEventListener('click', closeSettingsModal);
  dom.btnSaveSettings.addEventListener('click', saveSettingsFromModal);
  dom.settingsModal.addEventListener('click', (e) => {
    if (e.target === dom.settingsModal) closeSettingsModal();
  });

  dom.settingsTabs.forEach((tab) => {
    tab.addEventListener('click', () => switchSettingsTab(tab.dataset.settingsTab));
  });

  // Show/hide API Key toggles
  document.querySelectorAll('.toggle-secret').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.target);
      if (!target) return;
      const isPassword = target.type === 'password';
      target.type = isPassword ? 'text' : 'password';
      btn.textContent = isPassword ? 'Ẩn' : 'Hiện';
    });
  });

  // Reset session stats
  dom.btnResetStats.addEventListener('click', () => {
    state.sessionStats = { count: 0, totalTokens: 0, totalVnd: 0 };
    saveStats();
    updateStatsBar(state.draft.lastUsage);
    showToast('Đã đặt lại bộ đếm chi phí phiên.');
  });

  // Preset custom rule chips
  document.querySelectorAll('[data-add-rule]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const rule = chip.dataset.addRule;
      const cur = dom.customRulesInput.value.trim();
      dom.customRulesInput.value = cur ? `${cur}\n- ${rule}` : `- ${rule}`;
      dom.customRulesInput.focus();
    });
  });

  // Abbreviations CRUD
  dom.btnAddAbbr.addEventListener('click', addAbbreviationFromInput);
  dom.newAbbrValue.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addAbbreviationFromInput();
    }
  });
  dom.abbrTableBody.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-del-abbr]');
    if (!delBtn) return;
    const key = delBtn.dataset.delAbbr;
    delete state.abbreviations[key];
    saveAbbreviations(state.abbreviations);
    renderAbbreviationsTable();
    showToast(`Đã xóa phím tắt "${key}".`);
  });
  dom.btnResetAbbr.addEventListener('click', () => {
    if (!window.confirm('Khôi phục toàn bộ bộ gõ tắt về mặc định?')) return;
    state.abbreviations = resetAbbreviations();
    renderAbbreviationsTable();
    showToast('Đã khôi phục bộ gõ tắt mặc định.');
  });

  // Global Keyboard Shortcuts (Ctrl+Enter, Esc)
  document.addEventListener('keydown', (e) => {
    const modalOpen =
      !dom.settingsModal.classList.contains('hidden') ||
      !dom.checklistModal.classList.contains('hidden');

    if (e.key === 'Escape') {
      if (!dom.settingsModal.classList.contains('hidden')) {
        closeSettingsModal();
        return;
      }
      if (!dom.checklistModal.classList.contains('hidden')) {
        closeChecklistModal();
        return;
      }
      if (!dom.queueBar.classList.contains('hidden')) {
        dom.queueBar.classList.add('hidden');
      }
      return;
    }

    if (modalOpen) return;

    const isMod = (e.ctrlKey || e.metaKey) && !e.altKey;
    const keyLower = (e.key || '').toLowerCase();

    // Ctrl+Z / Cmd+Z -> Hoàn tác; Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y / Cmd+Y -> Làm lại
    if (isMod && !e.isComposing && keyLower === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        performRedo();
      } else {
        performUndo();
      }
      return;
    }

    if (isMod && !e.isComposing && !e.shiftKey && keyLower === 'y') {
      e.preventDefault();
      performRedo();
      return;
    }

    // Ctrl + Enter (hoặc Cmd + Enter trên macOS) -> Gửi duyệt AI
    if (isMod && e.key === 'Enter') {
      e.preventDefault();
      runAIReview();
    }
  });
}

// ============================================================================
// BOOTSTRAP
// ============================================================================
function init() {
  cacheDom();
  loadPersistedState();
  applyTheme();
  populateTemplateSelect();
  renderReviewRoleControls();
  renderProviderControls();
  renderQueue();
  updateStatsBar(state.draft.lastUsage);
  syncDraftToInputs();
  resetHistory();
  bindEvents();
}

document.addEventListener('DOMContentLoaded', init);
