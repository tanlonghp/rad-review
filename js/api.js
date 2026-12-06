/**
 * js/api.js
 * Xử lý gọi API đa nhà cung cấp (Google Gemini API & DeepSeek API),
 * ép định dạng JSON có cấu trúc, tính toán số token và ước tính chi phí VNĐ.
 */

import { buildDynamicChecklistPrompt } from './templates.js';

export const GEMINI_MODELS = {
  HYDROGEN: 'gemini-4-hydrogen',
  FLASH: 'gemini-3.8-flash'
};

export const DEFAULT_GEMINI_MODEL = GEMINI_MODELS.HYDROGEN;

export const MODEL_CATALOG = {
  'gemini-4-hydrogen': {
    provider: 'gemini',
    label: 'Gemini 4 Hydrogen',
    shortLabel: '4 Hydrogen',
    inputUsdPer1M: 1.50,
    outputUsdPer1M: 7.50
  },
  'gemini-3.8-flash': {
    provider: 'gemini',
    label: 'Gemini 3.8 Flash',
    shortLabel: '3.8 Flash',
    inputUsdPer1M: 0.75,
    outputUsdPer1M: 3.75
  },
  'deepseek-chat': {
    provider: 'deepseek',
    label: 'DeepSeek Chat',
    shortLabel: 'DeepSeek',
    inputUsdPer1M: 0.27,
    outputUsdPer1M: 1.10
  }
};

export function resolveGeminiModel(modelOrLegacyMode) {
  if (modelOrLegacyMode === GEMINI_MODELS.FLASH || modelOrLegacyMode === 'fast') {
    return GEMINI_MODELS.FLASH;
  }
  if (modelOrLegacyMode === GEMINI_MODELS.HYDROGEN || modelOrLegacyMode === 'pro') {
    return GEMINI_MODELS.HYDROGEN;
  }
  return DEFAULT_GEMINI_MODEL;
}

/**
 * Gemini native JSON Schema (OpenAPI 3.0 subset) để ép output chuẩn 4 thẻ.
 */
const GEMINI_ISSUE_ITEM_SCHEMA = {
  type: 'OBJECT',
  properties: {
    severity: {
      type: 'STRING',
      enum: ['high', 'medium', 'info']
    },
    section: {
      type: 'STRING',
      enum: ['findings', 'impression']
    },
    exact_quote: {
      type: 'STRING',
      description: 'Trích dẫn nguyên văn chính xác cụm từ lỗi nằm trong phần section tương ứng của bản nháp.'
    },
    issue: {
      type: 'STRING',
      description: 'Mô tả ngắn gọn, rõ ràng vấn đề phát hiện được.'
    },
    suggestion: {
      type: 'STRING',
      description: 'Đề xuất chỉnh sửa hoặc bổ sung cụ thể cho bác sĩ.'
    },
    edit_action: {
      type: 'STRING',
      enum: ['replace', 'append'],
      description: '"replace" để thay thế trực tiếp exact_quote trong target_section bằng replacement_text; "append" để thêm dòng mới vào cuối target_section (VD: bổ sung tổn thương bị sót vào Kết luận).'
    },
    target_section: {
      type: 'STRING',
      enum: ['findings', 'impression'],
      description: 'Phần bản nháp sẽ được sửa khi bấm nút Apply ("findings" hoặc "impression").'
    },
    replacement_text: {
      type: 'STRING',
      description: 'Đoạn văn bản hoàn chỉnh, sạch (KHÔNG có tiền tố như "Sửa thành:" hay dấu ngoặc kép bao ngoài) để thay thế trực tiếp cho exact_quote hoặc thêm vào cuối target_section khi bấm Apply. Nếu thiếu dữ liệu lâm sàng/hình ảnh, dùng [cần bổ sung ...] thay vì tự bịa.'
    }
  },
  required: [
    'severity',
    'section',
    'exact_quote',
    'issue',
    'suggestion',
    'edit_action',
    'target_section',
    'replacement_text'
  ]
};

export const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: {
      type: 'STRING',
      description: 'Tóm tắt 1-2 câu về chất lượng bản nháp và mức độ ưu tiên cần chỉnh sửa.'
    },
    logic_errors: {
      type: 'ARRAY',
      items: GEMINI_ISSUE_ITEM_SCHEMA
    },
    terminology_and_grading: {
      type: 'ARRAY',
      items: GEMINI_ISSUE_ITEM_SCHEMA
    },
    missing_details: {
      type: 'ARRAY',
      items: GEMINI_ISSUE_ITEM_SCHEMA
    },
    revised_report: {
      type: 'OBJECT',
      properties: {
        findings: { type: 'STRING' },
        impression: { type: 'STRING' }
      },
      required: ['findings', 'impression']
    }
  },
  required: [
    'summary',
    'logic_errors',
    'terminology_and_grading',
    'missing_details',
    'revised_report'
  ]
};

/**
 * Xây dựng System Prompt chuẩn y khoa với nguyên tắc chống ảo giác và checklist động.
 */
export function buildSystemPrompt({ templateId, customRules }) {
  const checklistBlock = buildDynamicChecklistPrompt(templateId);

  const lines = [
    'Bạn là Bác sĩ Chẩn đoán hình ảnh cao cấp (Senior Radiologist) chuyên rà soát chất lượng báo cáo CT/MRI bằng tiếng Việt chuẩn mực y khoa.',
    '',
    'NGUYÊN TẮC AN TOÀN Y KHOA (BẮT BUỘC TUÂN THỦ):',
    '1. TUYỆT ĐỐI KHÔNG tự bịa thêm dấu hiệu hình ảnh, số đo, vị trí giải phẫu hay tiền sử không có trong bản nháp hoặc ngữ cảnh lâm sàng.',
    '2. Trong phần revised_report, nếu thiếu dữ liệu quan trọng để kết luận hoặc phân độ, PHẢI đánh dấu rõ bằng cụm [cần bổ sung ...] thay vì tự suy diễn.',
    '3. So sánh chéo cực kỳ nghiêm ngặt giữa Ngữ cảnh lâm sàng, phần Mô tả (findings) và phần Kết luận (impression): bắt triệt để lỗi nhầm bên (Phải/Trái), nhầm hạ phân thùy/tầng đốt sống, lệch số đo, sót tổn thương có ý nghĩa lâm sàng.',
    '4. Kiểm tra chặt lỗi sai thuật ngữ phương tiện (ví dụ: dùng "giảm âm/tăng âm" của siêu âm trên CT/MRI; dùng "tỷ trọng/đậm độ" của CT trên MRI; dùng "tín hiệu" của MRI trên CT).',
    '   - LƯU Ý QUAN TRỌNG VỀ THUẬT NGỮ CT: Trên phim CT scan, thuật ngữ "đậm độ" (giảm đậm độ, đồng đậm độ, tăng đậm độ) là HOÀN TOÀN ĐÚNG và tương đương với "tỷ trọng". TUYỆT ĐỐI KHÔNG bắt lỗi, KHÔNG nhắc nhở hay đề xuất sửa "đậm độ" thành "tỷ trọng", và giữ nguyên cách dùng từ "đậm độ" của bác sĩ trong revised_report.',
    '5. Quy tắc trích dẫn exact_quote và chỉnh sửa nhanh 1 chạm (Apply):',
    '   - Với mọi mục trong logic_errors, terminology_and_grading, missing_details: trường "section" phải là "findings" hoặc "impression".',
    '   - Trường "exact_quote" PHẢI trích nguyên văn CHÍNH XÁC từng ký tự (kể cả hoa/thường, dấu câu, khoảng trắng) một cụm từ ngắn gọn (3 đến 18 từ), khu trú đúng phần cần sửa và TRÁNH chồng lấn giữa các lỗi khác nhau để bác sĩ bấm Apply từng lỗi độc lập.',
    '   - Nếu là chi tiết bị thiếu hoàn toàn chưa được nhắc tới, trích cụm từ/câu liên quan gần nhất để nối thêm thông tin; chỉ để chuỗi rỗng "" nếu phần đó hoàn toàn trống.',
    '   - Trường "edit_action": dùng "replace" khi thay thế trực tiếp exact_quote bằng replacement_text (khi đó target_section PHẢI trùng với section); dùng "append" khi cần thêm một dòng gạch đầu dòng mới vào cuối target_section (ví dụ: phát hiện tổn thương ở findings bị sót ở impression -> section="findings", target_section="impression", edit_action="append").',
    '   - Trường "replacement_text": PHẢI là văn bản báo cáo sạch, lắp trực tiếp được vào bản nháp (TUYỆT ĐỐI không kèm lời dẫn như "Sửa thành:", "Đổi thành:" hay dấu ngoặc kép bao ngoài). Luôn giữ quy ước dấu "#" trước số đo kích thước và dùng [cần bổ sung ...] nếu thiếu dữ liệu thực tế.',
    '6. Quy ước dấu "#" trước mọi số đo kích thước (hiểu là "khoảng"):',
    '   - Mọi số đo kích thước, đường kính, bề dày, chiều dài, độ lệch đường giữa... (VD: đơn vị mm, cm) BẮT BUỘC phải có dấu "#" ngay phía trước con số (chấp nhận dạng "#18 mm" hoặc "# 18 mm", "#34 x 28 mm" hoặc "# 34 x 28 mm").',
    '   - Nếu bản nháp ghi số đo kích thước nhưng THIẾU dấu "#" phía trước (VD: "kích thước 34 x 28 mm", "đường kính 11 mm"), PHẢI báo lỗi mức "medium" vào mục "terminology_and_grading", trích nguyên văn cụm từ chứa số đo thiếu "#" vào "exact_quote" và đề xuất thêm dấu "#" phía trước.',
    '   - Nếu bản nháp còn dấu "#" nhưng CHƯA có số phía sau (VD: "kích thước #", "kích thước # mm", "đường kính #"), PHẢI báo lỗi mức "high" vào mục "logic_errors" với nội dung "Chưa điền số đo sau dấu #", trích nguyên văn cụm từ chứa "#" vào "exact_quote".',
    '   - Trong phần "revised_report", MỌI số đo kích thước phải luôn có dấu "#" phía trước (VD: "#34 x 28 mm", "#18 mm"). Nếu bản nháp còn "#" chưa điền số, tuyệt đối không tự bịa số mà ghi "# [cần bổ sung số đo]".',
    '7. Phân loại mức độ severity:',
    '   - "high": nhầm bên Phải/Trái, lệch số đo, mâu thuẫn Mô tả - Kết luận, còn dấu "#" chưa điền số, sai thuật ngữ phương tiện nghiêm trọng, bỏ sót tổn thương quan trọng.',
    '   - "medium": thiếu dấu "#" trước số đo kích thước, sót tổn thương phụ ở Kết luận, thiếu chi tiết mô tả quan trọng (ngấm thuốc/washout, DWI/ADC, hạch, dịch, điểm mù).',
    '   - "info": gợi ý tối ưu văn phong hoặc bổ sung bảng phân độ (LI-RADS, Bosniak, Fleischner, Fazekas...).',
    '',
    checklistBlock,
    '',
    'ĐỊNH DẠNG ĐẦU RA BẮT BUỘC:',
    'Trả về DUY NHẤT một đối tượng JSON hợp lệ (không bọc markdown, không thêm lời giải thích ngoài JSON) theo đúng cấu trúc:',
    '{',
    '  "summary": "string",',
    '  "logic_errors": [{ "severity": "high|medium|info", "section": "findings|impression", "exact_quote": "string", "issue": "string", "suggestion": "string", "edit_action": "replace|append", "target_section": "findings|impression", "replacement_text": "string" }],',
    '  "terminology_and_grading": [{ "severity": "high|medium|info", "section": "findings|impression", "exact_quote": "string", "issue": "string", "suggestion": "string", "edit_action": "replace|append", "target_section": "findings|impression", "replacement_text": "string" }],',
    '  "missing_details": [{ "severity": "high|medium|info", "section": "findings|impression", "exact_quote": "string", "issue": "string", "suggestion": "string", "edit_action": "replace|append", "target_section": "findings|impression", "replacement_text": "string" }],',
    '  "revised_report": { "findings": "string", "impression": "string" }',
    '}'
  ];

  const trimmedRules = (customRules || '').trim();
  if (trimmedRules) {
    lines.push('', 'QUY TẮC DUYỆT CÁ NHÂN CỦA BÁC SĨ (ƯU TIÊN ÁP DỤNG):', trimmedRules);
  }

  return lines.join('\n');
}

export function buildUserPrompt({ clinicalContext, findings, impression }) {
  return [
    `NGỮ CẢNH LÂM SÀNG: ${(clinicalContext || '').trim() || '(Không cung cấp)'}`,
    '',
    '=== PHẦN MÔ TẢ (findings) ===',
    (findings || '').trim() || '(Trống)',
    '',
    '=== PHẦN KẾT LUẬN (impression) ===',
    (impression || '').trim() || '(Trống)'
  ].join('\n');
}

/**
 * Parse và chuẩn hóa JSON trả về từ AI để đảm bảo an toàn tuyệt đối cho UI.
 */
function parseAndNormalizeReviewJson(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('Phản hồi từ AI trống hoặc không hợp lệ.');
  }

  let cleaned = rawText.trim();
  // Phòng trường hợp model bọc trong ```json ... ```
  const fenceMatch = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    // Thử trích xuất khối JSON ngoài cùng
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    } else {
      throw new Error('AI không trả về đúng định dạng JSON. Vui lòng thử duyệt lại.');
    }
  }

  const normalizeItems = (arr) => {
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((item) => item && typeof item === 'object')
      .map((item) => {
        const section = item.section === 'impression' ? 'impression' : 'findings';
        const targetSection =
          item.target_section === 'impression' || item.target_section === 'findings'
            ? item.target_section
            : section;
        const editAction = item.edit_action === 'append' ? 'append' : 'replace';

        return {
          severity: ['high', 'medium', 'info'].includes(item.severity) ? item.severity : 'medium',
          section,
          exact_quote: typeof item.exact_quote === 'string' ? item.exact_quote.trim() : '',
          issue: typeof item.issue === 'string' ? item.issue.trim() : '',
          suggestion: typeof item.suggestion === 'string' ? item.suggestion.trim() : '',
          edit_action: editAction,
          target_section: targetSection,
          replacement_text: typeof item.replacement_text === 'string' ? item.replacement_text.trim() : ''
        };
      })
      .filter((item) => item.issue || item.suggestion);
  };

  return {
    summary:
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : 'Đã hoàn tất rà soát bản nháp báo cáo.',
    logic_errors: normalizeItems(parsed.logic_errors),
    terminology_and_grading: normalizeItems(parsed.terminology_and_grading),
    missing_details: normalizeItems(parsed.missing_details),
    revised_report: {
      findings:
        parsed.revised_report && typeof parsed.revised_report.findings === 'string'
          ? parsed.revised_report.findings.trim()
          : '',
      impression:
        parsed.revised_report && typeof parsed.revised_report.impression === 'string'
          ? parsed.revised_report.impression.trim()
          : ''
    }
  };
}

/**
 * Tính ước tính chi phí VNĐ từ số token đầu vào & đầu ra.
 */
export function calculateUsageCost({ model, inputTokens = 0, outputTokens = 0, usdToVnd = 25500 }) {
  const pricing = MODEL_CATALOG[model] || MODEL_CATALOG[DEFAULT_GEMINI_MODEL];
  const inputUsd = (inputTokens / 1_000_000) * pricing.inputUsdPer1M;
  const outputUsd = (outputTokens / 1_000_000) * pricing.outputUsdPer1M;
  const totalUsd = inputUsd + outputUsd;
  const costVnd = totalUsd * (Number(usdToVnd) || 25500);

  return {
    model,
    modelLabel: pricing.label,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    costUsd: totalUsd,
    costVnd
  };
}

export function formatVnd(amount) {
  if (!Number.isFinite(amount) || amount <= 0) return '0 đ';
  if (amount < 10) return `${amount.toFixed(1)} đ`;
  return `${Math.round(amount).toLocaleString('vi-VN')} đ`;
}

/**
 * Gọi Google Gemini API (gemini-4-hydrogen hoặc gemini-3.8-flash)
 */
async function callGeminiAPI({ apiKey, model, systemPrompt, userPrompt, signal }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const payload = {
    system_instruction: {
      parts: [{ text: systemPrompt }]
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }]
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: GEMINI_RESPONSE_SCHEMA
    }
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const apiMsg = data?.error?.message || `HTTP ${response.status}`;
    if (
      response.status === 401 ||
      response.status === 403 ||
      (response.status === 400 && /api[_ ]?key/i.test(apiMsg))
    ) {
      throw new Error(`Gemini API Key không hợp lệ hoặc thiếu quyền (${apiMsg}). Hãy kiểm tra lại trong Cài đặt.`);
    }
    if (response.status === 404) {
      throw new Error(`Model "${model}" không khả dụng trên tài khoản API của bạn (404): ${apiMsg}`);
    }
    if (response.status === 429) {
      throw new Error(`Gemini API vượt giới hạn gọi (429): ${apiMsg}`);
    }
    throw new Error(`Lỗi Gemini API (${response.status}): ${apiMsg}`);
  }

  const candidate = data?.candidates?.[0];
  const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  const nonThoughtParts = parts.filter((p) => !p.thought);
  const rawText = (nonThoughtParts.length > 0 ? nonThoughtParts : parts)
    .map((p) => p.text || '')
    .join('');
  if (!rawText) {
    const finishReason = candidate?.finishReason || 'UNKNOWN';
    throw new Error(`Gemini không trả về nội dung (finishReason: ${finishReason}).`);
  }

  const meta = data?.usageMetadata || {};
  const inputTokens = Number(meta.promptTokenCount || 0);
  // Gemini 3.8 / 4 tính thêm thoughtsTokenCount vào đầu ra
  const outputTokens = Number(meta.candidatesTokenCount || 0) + Number(meta.thoughtsTokenCount || 0);

  return {
    result: parseAndNormalizeReviewJson(rawText),
    inputTokens,
    outputTokens
  };
}

/**
 * Gọi DeepSeek API (OpenAI-compatible endpoint tại https://api.deepseek.com)
 */
async function callDeepSeekAPI({ apiKey, systemPrompt, userPrompt, signal }) {
  const endpoint = 'https://api.deepseek.com/chat/completions';

  const payload = {
    model: 'deepseek-chat',
    temperature: 0.15,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ]
  };

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify(payload),
    signal
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const apiMsg = data?.error?.message || `HTTP ${response.status}`;
    if (response.status === 401 || response.status === 403) {
      throw new Error(`DeepSeek API Key không hợp lệ (${apiMsg}). Hãy kiểm tra lại trong Cài đặt.`);
    }
    if (response.status === 402) {
      throw new Error(`Tài khoản DeepSeek hết số dư (402): ${apiMsg}`);
    }
    if (response.status === 429) {
      throw new Error(`DeepSeek API vượt giới hạn tốc độ (429): ${apiMsg}`);
    }
    throw new Error(`Lỗi DeepSeek API: ${apiMsg}`);
  }

  const rawText = data?.choices?.[0]?.message?.content || '';
  const usage = data?.usage || {};

  return {
    result: parseAndNormalizeReviewJson(rawText),
    inputTokens: Number(usage.prompt_tokens || 0),
    outputTokens: Number(usage.completion_tokens || 0)
  };
}

/**
 * Hàm điều phối chính để rà soát báo cáo CĐHA.
 */
export async function reviewRadiologyReport({
  provider,
  geminiModel,
  geminiMode,
  geminiApiKey,
  deepseekApiKey,
  usdToVnd,
  templateId,
  customRules,
  clinicalContext,
  findings,
  impression,
  signal
}) {
  const systemPrompt = buildSystemPrompt({ templateId, customRules });
  const userPrompt = buildUserPrompt({ clinicalContext, findings, impression });

  if (provider === 'deepseek') {
    const key = (deepseekApiKey || '').trim();
    if (!key) {
      throw new Error('Chưa nhập DeepSeek API Key. Vui lòng mở Cài đặt (⚙) để dán API Key hoặc chuyển sang Gemini.');
    }
    const { result, inputTokens, outputTokens } = await callDeepSeekAPI({
      apiKey: key,
      systemPrompt,
      userPrompt,
      signal
    });
    const usage = calculateUsageCost({
      model: 'deepseek-chat',
      inputTokens,
      outputTokens,
      usdToVnd
    });
    return { result, usage };
  }

  // Mặc định: Gemini API (gemini-4-hydrogen hoặc gemini-3.8-flash)
  const key = (geminiApiKey || '').trim();
  if (!key) {
    throw new Error('Chưa nhập Gemini API Key. Vui lòng mở Cài đặt (⚙) để nhập API Key (hoặc bấm "Chạy thử mô phỏng").');
  }
  const model = resolveGeminiModel(geminiModel || geminiMode);
  const { result, inputTokens, outputTokens } = await callGeminiAPI({
    apiKey: key,
    model,
    systemPrompt,
    userPrompt,
    signal
  });
  const usage = calculateUsageCost({
    model,
    inputTokens,
    outputTokens,
    usdToVnd
  });
  return { result, usage };
}
