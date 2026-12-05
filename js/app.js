/**
 * js/app.js
 * Điều phối trạng thái ứng dụng RadReview:
 * - Tự động lưu nháp & Hàng đợi ca đang đọc dở (Hold Queue)
 * - Bộ mẫu báo cáo, gõ tắt Space/Tab, phím tắt F2 và Ctrl+Enter
 * - Tích hợp AI đa nhà cung cấp (Gemini & DeepSeek) + chế độ mô phỏng Demo
 * - Kết nối 4 thẻ kết quả với lớp nền Highlight đồng bộ
 */

import {
  REPORT_TEMPLATES,
  SAMPLE_ERROR_CASE,
  DEMO_REVIEW_RESULT,
  getTemplateById
} from './templates.js';

import {
  loadAbbreviations,
  saveAbbreviations,
  resetAbbreviations,
  tryExpandAbbreviation,
  jumpToNextPlaceholder
} from './abbreviations.js';

import {
  reviewRadiologyReport,
  formatVnd
} from './api.js';

import { HighlightEditor } from './highlighter.js';

// ============================================================================
// STORAGE KEYS & DEFAULTS
// ============================================================================
const KEYS = {
  SETTINGS: 'radreview_settings_v1',
  DRAFT: 'radreview_draft_v1',
  QUEUE: 'radreview_queue_v1',
  STATS: 'radreview_session_stats_v1'
};

const DEFAULT_SETTINGS = {
  theme: 'dark',
  provider: 'gemini', // 'gemini' | 'deepseek'
  geminiMode: 'fast', // 'fast' (2.5 Flash) | 'pro' (2.5 Pro)
  geminiApiKey: '',
  deepseekApiKey: '',
  usdToVnd: 25500,
  customRules: '',
  showHighlights: true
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
  matchedIssueIds: {
    findings: new Set(),
    impression: new Set()
  },
  undoSnapshot: null,
  isReviewing: false,
  abortController: null,
  saveTimer: null,
  abbrFeedbackTimer: null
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
    isDemo: false
  };
}

// ============================================================================
// DOM REFERENCES
// ============================================================================
const dom = {};

function cacheDom() {
  const ids = [
    'templateSelect', 'btnApplyTemplate', 'btnViewChecklist', 'checklistBadgeText',
    'geminiModeGroup', 'btnModeFast', 'btnModePro', 'deepseekActiveBadge',
    'btnToggleQueue', 'queueCountBadge', 'btnThemeToggle', 'btnOpenSettings',
    'queueBar', 'btnHoldAndNew', 'btnCloseQueue', 'queueList',
    'mobileIssueBadge',
    'clinicalContext', 'btnLoadSample', 'btnNextField', 'btnHoldCase', 'btnClearEditor',
    'toggleHighlights', 'saveStatus',
    'findingsWrap', 'findingsBackdrop', 'findingsHighlights', 'findingsInput', 'findingsPlaceholderHint',
    'impressionWrap', 'impressionBackdrop', 'impressionHighlights', 'impressionInput', 'impressionPlaceholderHint',
    'btnCopyDraft', 'wordCountMeta', 'abbrFeedback', 'btnUndoApply', 'btnReviewAI',
    'reviewStatusPill', 'lastTokenText', 'sessionCostText', 'reviewBody',
    'reviewEmptyState', 'btnEmptyOpenSettings', 'btnRunDemoReview',
    'reviewLoadingState', 'loadingTitle', 'loadingSubtitle',
    'reviewErrorState', 'reviewErrorMessage', 'btnDismissError', 'btnErrorOpenSettings', 'btnErrorRunDemo',
    'reviewResults', 'reviewSummaryBanner',
    'countLogic', 'listLogic',
    'countTerminology', 'listTerminology',
    'countMissing', 'listMissing',
    'btnCopyRIS', 'btnApplyRevised', 'revisedFindings', 'revisedImpression',
    'settingsModal', 'btnCloseSettings', 'btnSaveSettings',
    'geminiApiKey', 'deepseekApiKey', 'usdToVndRate', 'settingsSessionSummary', 'btnResetStats',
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
}

// ============================================================================
// HIGHLIGHT EDITORS
// ============================================================================
let findingsHighlighter = null;
let impressionHighlighter = null;

function initHighlighters() {
  const handleMatchChange = (section, matchedSet) => {
    state.matchedIssueIds[section] = matchedSet;
    updateResolvedIssueCards();
  };

  findingsHighlighter = new HighlightEditor({
    section: 'findings',
    wrapEl: dom.findingsWrap,
    backdropEl: dom.findingsBackdrop,
    highlightsEl: dom.findingsHighlights,
    textareaEl: dom.findingsInput,
    onMatchChange: handleMatchChange
  });

  impressionHighlighter = new HighlightEditor({
    section: 'impression',
    wrapEl: dom.impressionWrap,
    backdropEl: dom.impressionBackdrop,
    highlightsEl: dom.impressionHighlights,
    textareaEl: dom.impressionInput,
    onMatchChange: handleMatchChange
  });

  applyHighlightVisibility();
}

function getHighlighter(section) {
  return section === 'impression' ? impressionHighlighter : findingsHighlighter;
}

function applyHighlightVisibility() {
  const show = Boolean(state.settings.showHighlights);
  dom.toggleHighlights.checked = show;
  findingsHighlighter?.setShowPassive(show);
  impressionHighlighter?.setShowPassive(show);
}

// ============================================================================
// STORAGE HELPERS
// ============================================================================
function loadPersistedState() {
  try {
    const rawSettings = localStorage.getItem(KEYS.SETTINGS);
    if (rawSettings) {
      state.settings = { ...DEFAULT_SETTINGS, ...JSON.parse(rawSettings) };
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
        state.draft = { ...createEmptyDraft(), ...parsed };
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
  document.documentElement.setAttribute('data-theme', state.settings.theme === 'light' ? 'light' : 'dark');
}

function renderProviderControls() {
  const isGemini = state.settings.provider !== 'deepseek';
  dom.geminiModeGroup.classList.toggle('hidden', !isGemini);
  dom.deepseekActiveBadge.classList.toggle('hidden', isGemini);

  dom.btnModeFast.classList.toggle('active', state.settings.geminiMode !== 'pro');
  dom.btnModePro.classList.toggle('active', state.settings.geminiMode === 'pro');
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
  dom.checklistBadgeText.textContent = `Checklist: ${tpl.modalityBadge}`;
  dom.btnViewChecklist.title = `Xem checklist & phân độ (${tpl.gradingSystems.join(', ')})`;
}

// ============================================================================
// EDITOR SYNC & METRICS
// ============================================================================
function syncDraftToInputs() {
  dom.templateSelect.value = state.draft.templateId || 'ct_abdomen';
  dom.clinicalContext.value = state.draft.clinicalContext || '';
  dom.findingsInput.value = state.draft.findings || '';
  dom.impressionInput.value = state.draft.impression || '';

  updateChecklistBadge();
  updateEditorMetrics();
  findingsHighlighter.render();
  impressionHighlighter.render();

  if (state.draft.aiResult) {
    renderReviewResults(state.draft.aiResult, state.draft.lastUsage, state.draft.isDemo);
  } else {
    resetReviewPanelToEmpty();
  }
}

function updateEditorMetrics() {
  const fText = dom.findingsInput.value || '';
  const iText = dom.impressionInput.value || '';
  const combined = `${fText} ${iText}`.trim();
  const words = combined ? combined.split(/\s+/).length : 0;
  const chars = fText.length + iText.length;
  dom.wordCountMeta.textContent = `${words} từ • ${chars} ký tự`;

  const fHashes = (fText.match(/#/g) || []).length;
  const iHashes = (iText.match(/#/g) || []).length;

  dom.findingsPlaceholderHint.textContent = fHashes > 0 ? `Còn ${fHashes} mục # (F2)` : '';
  dom.findingsPlaceholderHint.classList.toggle('hidden', fHashes === 0);

  dom.impressionPlaceholderHint.textContent = iHashes > 0 ? `Còn ${iHashes} mục # (F2)` : '';
  dom.impressionPlaceholderHint.classList.toggle('hidden', iHashes === 0);
}

function showAbbrFeedback(key, value) {
  dom.abbrFeedback.textContent = `Đã bung: ${key} → ${value}`;
  if (state.abbrFeedbackTimer) clearTimeout(state.abbrFeedbackTimer);
  state.abbrFeedbackTimer = setTimeout(() => {
    dom.abbrFeedback.textContent = '';
  }, 2200);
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
  state.undoSnapshot = null;
  dom.btnUndoApply.classList.add('hidden');
  saveDraftNow();
  syncDraftToInputs();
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

  state.draft = targetCase;
  state.undoSnapshot = null;
  dom.btnUndoApply.classList.add('hidden');

  saveQueue();
  saveDraftNow();
  renderQueue();
  syncDraftToInputs();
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
  findingsHighlighter.clearIssues();
  impressionHighlighter.clearIssues();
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

  state.isReviewing = true;
  dom.btnReviewAI.disabled = true;
  dom.reviewErrorState.classList.add('hidden');
  setReviewViewState('loading');

  const isDeepSeek = state.settings.provider === 'deepseek';
  const activeModelLabel = isDeepSeek
    ? 'DeepSeek Chat'
    : state.settings.geminiMode === 'pro'
      ? 'Gemini 2.5 Pro (Chuyên sâu)'
      : 'Gemini 2.5 Flash (Nhanh)';

  const tpl = getTemplateById(state.draft.templateId);
  dom.loadingTitle.textContent = `Đang rà soát bằng ${activeModelLabel}...`;
  dom.loadingSubtitle.textContent = `Áp dụng checklist ${tpl.name} (${tpl.gradingSystems.join(', ')}) • temperature = 0.15`;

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
      geminiMode: state.settings.geminiMode,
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
    state.draft.isDemo = false;
    saveDraftNow();

    renderReviewResults(result, usage, false);
    showToast('Hoàn tất rà soát AI!');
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
 * Chạy thử giao diện 4 thẻ + lớp Highlight đồng bộ với ca mẫu có lỗi mà không cần API Key.
 */
function runDemoSimulation() {
  // Nếu ô soạn thảo đang trống hoặc khác ca mẫu, tự nạp ca mẫu để exact_quote khớp 100%
  const matchesSample =
    dom.findingsInput.value.includes('khối giảm âm') &&
    dom.impressionInput.value.includes('Khối u gan trái');

  if (!matchesSample) {
    loadSampleErrorCase(true);
  }

  const demoUsage = {
    model: 'demo',
    modelLabel: 'Mô phỏng Demo',
    inputTokens: 980,
    outputTokens: 640,
    totalTokens: 1620,
    costVnd: 0
  };

  state.draft.aiResult = JSON.parse(JSON.stringify(DEMO_REVIEW_RESULT));
  state.draft.lastUsage = demoUsage;
  state.draft.isDemo = true;
  saveDraftNow();

  dom.reviewErrorState.classList.add('hidden');
  renderReviewResults(state.draft.aiResult, demoUsage, true);
  showToast('Đã tải kết quả mô phỏng! Rê chuột hoặc bấm vào thẻ lỗi để thử bôi đỏ đồng bộ.');

  if (window.innerWidth <= 960) {
    setMobilePane('review');
  }
}

// ============================================================================
// RENDER 4 AI CARDS & SYNC WITH HIGHLIGHT BACKDROP OVERLAY
// ============================================================================
function renderReviewResults(result, usage, isDemo = false) {
  setReviewViewState('results');

  // Gắn ID ổn định cho từng mục lỗi để liên kết giữa thẻ bên phải & <mark> bên trái
  const withIds = (list, prefix) =>
    (list || []).map((item, idx) => ({
      ...item,
      id: `${prefix}_${idx}`
    }));

  const logicItems = withIds(result.logic_errors, 'logic');
  const termItems = withIds(result.terminology_and_grading, 'term');
  const missingItems = withIds(result.missing_details, 'missing');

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

  dom.mobileIssueBadge.textContent = String(totalIssues);
  dom.mobileIssueBadge.classList.toggle('hidden', totalIssues === 0);

  updateStatsBar(usage);

  // Summary Banner
  dom.reviewSummaryBanner.textContent = result.summary || 'Đã hoàn tất rà soát bản nháp.';

  // Render Cards 1, 2, 3
  renderIssueCardList(dom.listLogic, dom.countLogic, logicItems, 'Không phát hiện lỗi logic hay mâu thuẫn Mô tả – Kết luận.');
  renderIssueCardList(dom.listTerminology, dom.countTerminology, termItems, 'Thuật ngữ phương tiện phù hợp, không có gợi ý phân độ bổ sung.');
  renderIssueCardList(dom.listMissing, dom.countMissing, missingItems, 'Các chi tiết mô tả cơ bản đã tương đối đầy đủ.');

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

  // Đẩy toàn bộ issues sang 2 lớp Highlight Backdrop Overlay
  findingsHighlighter.setIssues(state.flattenedIssues);
  impressionHighlighter.setIssues(state.flattenedIssues);
}

function renderIssueCardList(containerEl, countEl, items, emptyText) {
  countEl.textContent = String(items.length);
  countEl.classList.toggle(
    'has-high',
    items.some((i) => i.severity === 'high')
  );

  if (items.length === 0) {
    containerEl.innerHTML = `<div class="issue-empty">✓ ${escapeHtml(emptyText)}</div>`;
    return;
  }

  const sevLabels = {
    high: 'Nghiêm trọng',
    medium: 'Cần lưu ý',
    info: 'Gợi ý'
  };

  containerEl.innerHTML = items
    .map((item) => {
      const secLabel = item.section === 'impression' ? 'Kết luận' : 'Mô tả';
      const quoteHtml = item.exact_quote
        ? `<div class="issue-quote">“${escapeHtml(item.exact_quote)}”</div>`
        : '';

      return `
        <div
          class="issue-item sev-${escapeHtml(item.severity)}"
          data-issue-id="${escapeHtml(item.id)}"
          data-section="${escapeHtml(item.section)}"
          tabindex="0"
          role="button"
          title="Rê chuột để bôi đỏ • Bấm để nhảy tới đúng dòng và bôi đen cụm từ cần sửa"
        >
          <div class="issue-meta-row">
            <div class="issue-badges">
              <span class="badge-sev ${escapeHtml(item.severity)}">${escapeHtml(sevLabels[item.severity] || 'Lưu ý')}</span>
              <span class="badge-sec">${escapeHtml(secLabel)}</span>
              <span class="badge-resolved hidden" data-resolved-badge="${escapeHtml(item.id)}">Đã chỉnh sửa</span>
            </div>
            <span class="issue-locate-hint">${item.exact_quote ? 'Bấm để sửa →' : ''}</span>
          </div>
          ${quoteHtml}
          <p class="issue-desc">${escapeHtml(item.issue)}</p>
          ${item.suggestion ? `<p class="issue-suggestion"><strong>Gợi ý:</strong> ${escapeHtml(item.suggestion)}</p>` : ''}
        </div>
      `;
    })
    .join('');

  // Gắn tương tác Hover & Click cho từng thẻ lỗi
  containerEl.querySelectorAll('.issue-item').forEach((cardEl) => {
    const issueId = cardEl.dataset.issueId;
    const section = cardEl.dataset.section;

    cardEl.addEventListener('mouseenter', () => {
      getHighlighter(section).setHoveredIssue(issueId);
    });

    cardEl.addEventListener('mouseleave', () => {
      getHighlighter(section).setHoveredIssue(null);
    });

    const activateCard = () => {
      if (window.innerWidth <= 960) {
        setMobilePane('editor');
      }
      const located = getHighlighter(section).focusIssue(issueId);
      if (!located) {
        showToast('Cụm từ này không còn khớp nguyên văn (có thể bạn đã chỉnh sửa).', 'warning');
      }
    };

    cardEl.addEventListener('click', activateCard);
    cardEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activateCard();
      }
    });
  });
}

/**
 * Đánh dấu nhẹ các thẻ lỗi có exact_quote đã được bác sĩ sửa trực tiếp trong bản nháp.
 */
function updateResolvedIssueCards() {
  for (const issue of state.flattenedIssues) {
    if (!issue.exact_quote) continue;
    const isStillPresent = state.matchedIssueIds[issue.section]?.has(issue.id);
    const cardEl = dom.reviewResults.querySelector(`.issue-item[data-issue-id="${CSS.escape(issue.id)}"]`);
    const badgeEl = dom.reviewResults.querySelector(`[data-resolved-badge="${CSS.escape(issue.id)}"]`);
    if (cardEl && badgeEl) {
      cardEl.classList.toggle('resolved', !isStillPresent);
      badgeEl.classList.toggle('hidden', isStillPresent);
    }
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

  state.draft.templateId = tpl.id;
  state.draft.clinicalContext = tpl.defaultContext;
  state.draft.findings = tpl.findings;
  state.draft.impression = tpl.impression;
  state.draft.aiResult = null;
  state.draft.lastUsage = null;
  state.draft.isDemo = false;

  saveDraftNow();
  syncDraftToInputs();
  showToast(`Đã nạp mẫu ${tpl.name}. Nhấn F2 để nhảy nhanh qua các vị trí #.`);
}

function loadSampleErrorCase(silent = false) {
  state.draft.templateId = SAMPLE_ERROR_CASE.templateId;
  state.draft.clinicalContext = SAMPLE_ERROR_CASE.clinicalContext;
  state.draft.findings = SAMPLE_ERROR_CASE.findings;
  state.draft.impression = SAMPLE_ERROR_CASE.impression;
  state.draft.aiResult = null;
  state.draft.lastUsage = null;
  state.draft.isDemo = false;
  state.undoSnapshot = null;
  dom.btnUndoApply.classList.add('hidden');

  saveDraftNow();
  syncDraftToInputs();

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

  // Lưu bản sao để cho phép hoàn tác 1 chạm
  state.undoSnapshot = {
    findings: state.draft.findings,
    impression: state.draft.impression
  };
  dom.btnUndoApply.classList.remove('hidden');

  state.draft.findings = revised.findings || state.draft.findings;
  state.draft.impression = revised.impression || state.draft.impression;

  dom.findingsInput.value = state.draft.findings;
  dom.impressionInput.value = state.draft.impression;
  updateEditorMetrics();
  findingsHighlighter.render();
  impressionHighlighter.render();
  saveDraftNow();

  if (window.innerWidth <= 960) {
    setMobilePane('editor');
  }
  showToast('Đã áp dụng bản đề xuất vào trình soạn thảo. Kiểm tra các mục [cần bổ sung ...] nếu có!');
}

function undoApplyRevised() {
  if (!state.undoSnapshot) return;
  state.draft.findings = state.undoSnapshot.findings;
  state.draft.impression = state.undoSnapshot.impression;
  state.undoSnapshot = null;
  dom.btnUndoApply.classList.add('hidden');

  dom.findingsInput.value = state.draft.findings;
  dom.impressionInput.value = state.draft.impression;
  updateEditorMetrics();
  findingsHighlighter.render();
  impressionHighlighter.render();
  saveDraftNow();
  showToast('Đã khôi phục bản nháp trước khi áp dụng.');
}

async function copyRevisedForRIS() {
  const revised = state.draft.aiResult?.revised_report;
  if (!revised) return;
  const formatted = `MÔ TẢ:\n${revised.findings || ''}\n\nKẾT LUẬN:\n${revised.impression || ''}`.trim();
  try {
    await copyTextToClipboard(formatted);
    showToast('Đã copy bản đề xuất chuẩn định dạng RIS/HIS!');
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
    showToast('Đã copy bản nháp hiện tại!');
  } catch {
    showToast('Không thể copy vào clipboard.', 'error');
  }
}

// ============================================================================
// SETTINGS MODAL & ABBREVIATIONS MANAGER
// ============================================================================
function openSettingsModal(initialTab = 'api') {
  // Đổ dữ liệu cài đặt hiện tại vào form
  dom.providerRadios.forEach((radio) => {
    radio.checked = radio.value === state.settings.provider;
  });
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
  const selectedProvider = Array.from(dom.providerRadios).find((r) => r.checked)?.value || 'gemini';
  state.settings.provider = selectedProvider;
  state.settings.geminiApiKey = dom.geminiApiKey.value.trim();
  state.settings.deepseekApiKey = dom.deepseekApiKey.value.trim();
  state.settings.usdToVnd = Math.max(15000, Number(dom.usdToVndRate.value) || 25500);
  state.settings.customRules = dom.customRulesInput.value;

  saveSettings();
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
  dom.checklistModalTitle.textContent = `Checklist động — ${tpl.name}`;
  dom.checklistModalBody.innerHTML = `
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

  // Quick Gemini Mode Switcher
  dom.btnModeFast.addEventListener('click', () => {
    state.settings.geminiMode = 'fast';
    saveSettings();
    renderProviderControls();
    showToast('Chế độ Nhanh: Gemini 2.5 Flash');
  });
  dom.btnModePro.addEventListener('click', () => {
    state.settings.geminiMode = 'pro';
    saveSettings();
    renderProviderControls();
    showToast('Chế độ Chuyên sâu: Gemini 2.5 Pro');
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

  // Editor inputs & auto-save
  dom.clinicalContext.addEventListener('input', () => {
    state.draft.clinicalContext = dom.clinicalContext.value;
    scheduleSaveDraft();
  });

  const bindTextareaBehavior = (textarea, fieldKey) => {
    textarea.addEventListener('input', () => {
      state.draft[fieldKey] = textarea.value;
      updateEditorMetrics();
      scheduleSaveDraft();
    });

    // Bung phím gõ tắt khi nhấn Space hoặc Tab
    textarea.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Tab') {
        const res = tryExpandAbbreviation(textarea, e.key, state.abbreviations);
        if (res.expanded) {
          e.preventDefault();
          showAbbrFeedback(res.key, res.value);
        }
      }
    });
  };

  bindTextareaBehavior(dom.findingsInput, 'findings');
  bindTextareaBehavior(dom.impressionInput, 'impression');

  // Editor toolbar buttons
  dom.btnLoadSample.addEventListener('click', () => loadSampleErrorCase(false));
  dom.btnNextField.addEventListener('click', () => {
    const found = jumpToNextPlaceholder([dom.findingsInput, dom.impressionInput]);
    if (!found) {
      showToast('Không còn ký tự # nào trong bản nháp.', 'warning');
    }
  });
  dom.btnClearEditor.addEventListener('click', () => {
    if (!isDraftNonEmpty(state.draft)) return;
    if (!window.confirm('Xóa trắng nội dung ca hiện tại?')) return;
    state.draft = createEmptyDraft(state.draft.templateId);
    state.undoSnapshot = null;
    dom.btnUndoApply.classList.add('hidden');
    saveDraftNow();
    syncDraftToInputs();
  });

  dom.toggleHighlights.addEventListener('change', () => {
    state.settings.showHighlights = dom.toggleHighlights.checked;
    saveSettings();
    applyHighlightVisibility();
  });

  dom.btnCopyDraft.addEventListener('click', copyCurrentDraft);
  dom.btnUndoApply.addEventListener('click', undoApplyRevised);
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

  // Global Keyboard Shortcuts (Ctrl+Enter, F2, Esc)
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

    // Ctrl + Enter (hoặc Cmd + Enter trên macOS) -> Gửi duyệt AI
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runAIReview();
      return;
    }

    // F2 -> Nhảy nhanh tới ký tự # tiếp theo
    if (e.key === 'F2') {
      e.preventDefault();
      const found = jumpToNextPlaceholder([dom.findingsInput, dom.impressionInput]);
      if (!found) {
        showToast('Không còn ký tự # nào để điền.', 'warning');
      }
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
  renderProviderControls();
  initHighlighters();
  renderQueue();
  updateStatsBar(state.draft.lastUsage);
  syncDraftToInputs();
  bindEvents();
}

document.addEventListener('DOMContentLoaded', init);
