/**
 * js/api.js
 * Xử lý gọi API đa nhà cung cấp (Google Gemini API & DeepSeek API),
 * ép định dạng JSON có cấu trúc, chống ảo giác (temperature = 0.15),
 * tính toán số token và ước tính chi phí VNĐ.
 */

import { buildDynamicChecklistPrompt } from './templates.js';

export const MODEL_CATALOG = {
  'gemini-2.5-flash': {
    provider: 'gemini',
    label: 'Gemini 2.5 Flash (Nhanh)',
    inputUsdPer1M: 0.30,
    outputUsdPer1M: 2.50
  },
  'gemini-2.5-pro': {
    provider: 'gemini',
    label: 'Gemini 2.5 Pro (Chuyên sâu)',
    inputUsdPer1M: 1.25,
    outputUsdPer1M: 10.00
  },
  'deepseek-chat': {
    provider: 'deepseek',
    label: 'DeepSeek Chat',
    inputUsdPer1M: 0.27,
    outputUsdPer1M: 1.10
  }
};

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
      description: 'Đề xuất chỉnh sửa hoặc bổ sung cụ thể.'
    }
  },
  required: ['severity', 'section', 'exact_quote', 'issue', 'suggestion']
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
    '4. Kiểm tra chặt lỗi sai thuật ngữ phương tiện (ví dụ: dùng "giảm âm/tăng âm" của siêu âm trên CT/MRI; dùng "tỷ trọng" của CT trên MRI; dùng "tín hiệu" của MRI trên CT).',
    '5. Quy tắc trích dẫn exact_quote (QUAN TRỌNG CHO HỆ THỐNG BÔI ĐEN TỰ ĐỘNG):',
    '   - Với mọi mục trong logic_errors, terminology_and_grading, missing_details: trường "section" phải là "findings" hoặc "impression".',
    '   - Trường "exact_quote" PHẢI trích nguyên văn CHÍNH XÁC từng ký tự (kể cả hoa/thường, dấu câu, khoảng trắng) một cụm từ ngắn (từ 3 đến 18 từ) đang có thật trong đúng phần section đó của bản nháp để giao diện bôi đen chính xác.',
    '   - Nếu là chi tiết bị thiếu hoàn toàn chưa được nhắc tới, hãy trích câu liên quan gần nhất (ví dụ câu mô tả tạng đó hoặc câu cuối đoạn) để bác sĩ nhảy tới đúng dòng cần bổ sung; chỉ để chuỗi rỗng "" nếu phần đó hoàn toàn trống.',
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
    '  "logic_errors": [{ "severity": "high|medium|info", "section": "findings|impression", "exact_quote": "string", "issue": "string", "suggestion": "string" }],',
    '  "terminology_and_grading": [{ "severity": "high|medium|info", "section": "findings|impression", "exact_quote": "string", "issue": "string", "suggestion": "string" }],',
    '  "missing_details": [{ "severity": "high|medium|info", "section": "findings|impression", "exact_quote": "string", "issue": "string", "suggestion": "string" }],',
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
      .map((item) => ({
        severity: ['high', 'medium', 'info'].includes(item.severity) ? item.severity : 'medium',
        section: item.section === 'impression' ? 'impression' : 'findings',
        exact_quote: typeof item.exact_quote === 'string' ? item.exact_quote.trim() : '',
        issue: typeof item.issue === 'string' ? item.issue.trim() : '',
        suggestion: typeof item.suggestion === 'string' ? item.suggestion.trim() : ''
      }))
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
  const pricing = MODEL_CATALOG[model] || MODEL_CATALOG['gemini-2.5-flash'];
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
 * Gọi Google Gemini API (gemini-2.5-flash hoặc gemini-2.5-pro)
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
      temperature: 0.15,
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
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new Error(`Gemini API Key không hợp lệ hoặc thiếu quyền (${apiMsg}). Hãy kiểm tra lại trong Cài đặt.`);
    }
    if (response.status === 429) {
      throw new Error(`Gemini API vượt giới hạn gọi (429): ${apiMsg}`);
    }
    throw new Error(`Lỗi Gemini API: ${apiMsg}`);
  }

  const candidate = data?.candidates?.[0];
  const rawText = candidate?.content?.parts?.map((p) => p.text || '').join('') || '';
  if (!rawText) {
    const finishReason = candidate?.finishReason || 'UNKNOWN';
    throw new Error(`Gemini không trả về nội dung (finishReason: ${finishReason}).`);
  }

  const meta = data?.usageMetadata || {};
  const inputTokens = Number(meta.promptTokenCount || 0);
  // Gemini 2.5 có thể tính thêm thoughtsTokenCount vào đầu ra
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

  // Mặc định: Gemini API
  const key = (geminiApiKey || '').trim();
  if (!key) {
    throw new Error('Chưa nhập Gemini API Key. Vui lòng mở Cài đặt (⚙) để nhập API Key (hoặc bấm "Chạy thử mô phỏng").');
  }
  const model = geminiMode === 'pro' ? 'gemini-2.5-pro' : 'gemini-2.5-flash';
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
