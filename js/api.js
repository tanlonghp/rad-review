/**
 * js/api.js
 * Xử lý gọi API đa nhà cung cấp (Google Gemini API & DeepSeek API),
 * ép định dạng JSON có cấu trúc, tính toán số token và ước tính chi phí VNĐ.
 */

import {
  buildDynamicChecklistPrompt,
  getModalityProfile,
  getTemplateById,
  resolveModality
} from './templates.js';

export const GEMINI_MODELS = {
  HYDROGEN: 'gemini-4-hydrogen',
  FLASH: 'gemini-3.8-flash',
  FLASH_LITE: 'gemini-3.5-flash-lite'
};

export const DEFAULT_GEMINI_MODEL = GEMINI_MODELS.HYDROGEN;

export const REVIEW_ROLES = {
  JUNIOR: 'junior',
  SENIOR: 'senior'
};

export const DEFAULT_REVIEW_ROLE = REVIEW_ROLES.JUNIOR;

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
  'gemini-3.5-flash-lite': {
    provider: 'gemini',
    label: 'Gemini 3.5 Flash-Lite',
    shortLabel: '3.5 Lite',
    inputUsdPer1M: 0.30,
    outputUsdPer1M: 2.50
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
  if (modelOrLegacyMode === GEMINI_MODELS.FLASH_LITE || modelOrLegacyMode === 'lite') {
    return GEMINI_MODELS.FLASH_LITE;
  }
  if (modelOrLegacyMode === GEMINI_MODELS.FLASH || modelOrLegacyMode === 'fast') {
    return GEMINI_MODELS.FLASH;
  }
  if (modelOrLegacyMode === GEMINI_MODELS.HYDROGEN || modelOrLegacyMode === 'pro') {
    return GEMINI_MODELS.HYDROGEN;
  }
  return DEFAULT_GEMINI_MODEL;
}

export function resolveReviewRole(role) {
  return role === REVIEW_ROLES.SENIOR ? REVIEW_ROLES.SENIOR : REVIEW_ROLES.JUNIOR;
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
 * Xây dựng khối quy tắc đối chiếu kỹ thuật chụp & thuật ngữ chuyên ngành bắt buộc.
 */
function buildModalityTerminologyRules(modality, tpl) {
  const profile = getModalityProfile(modality);
  const templateLabel =
    tpl && tpl.modality === profile.code
      ? `${profile.fullLabel} — Mẫu: ${tpl.name}`
      : `${profile.fullLabel} (${profile.code})`;

  return [
    `ĐỐI CHIẾU KỸ THUẬT CHỤP & THUẬT NGỮ BẮT BUỘC (KỸ THUẬT ĐANG CHỌN: ${templateLabel}):`,
    `   - Kỹ thuật đang chọn là chuẩn đối chiếu BẮT BUỘC: chọn CT phải nhận xét theo thuật ngữ & khả năng khảo sát của CT, chọn MRI dùng thuật ngữ & chuỗi xung MRI, chọn Siêu âm dùng thuật ngữ hồi âm/Doppler Siêu âm, chọn X-quang dùng thuật ngữ X-quang quy ước.`,
    `   - Thuật ngữ CHUẨN cho ${profile.fullLabel}: ${profile.preferredTerms}`,
    `   - ${profile.unitConvention}`,
    `   - Thuật ngữ SAI KỸ THUẬT CẦN BẮT LỖI (mức "high" vào "terminology_and_grading"): ${profile.forbiddenTerms}`,
    `   - Nếu bản nháp sử dụng thuật ngữ thuộc kỹ thuật khác không khớp với ${profile.code}, BẮT BUỘC báo lỗi mức "high", trích nguyên văn cụm từ sai vào "exact_quote" và đề xuất thay bằng đúng thuật ngữ tương ứng của ${profile.fullLabel}.`,
    `   - Nếu Ngữ cảnh lâm sàng hoặc câu chữ trong bản nháp (VD: "...trên phim CT/MRI/siêu âm...") mâu thuẫn với kỹ thuật đang chọn (${profile.fullLabel}), PHẢI cảnh báo rõ sự không khớp kỹ thuật vào "logic_errors".`,
    `   - Nguyên tắc phản hồi của AI: ${profile.aiGuidance}`
  ];
}

/**
 * Xây dựng System Prompt theo chế độ Junior (chuyên sâu) hoặc Senior (chính tả - bố cục - logic).
 */
export function buildSystemPrompt({ templateId, modality, reviewRole = DEFAULT_REVIEW_ROLE, customRules }) {
  const role = resolveReviewRole(reviewRole);
  const tpl = getTemplateById(templateId);
  const activeModality = resolveModality(modality || tpl.modality);
  const profile = getModalityProfile(activeModality);

  const sharedQuoteAndHashRules = [
    'Quy tắc trích dẫn exact_quote và chỉnh sửa nhanh 1 chạm (Apply):',
    '   - Với mọi mục trong logic_errors, terminology_and_grading, missing_details: trường "section" phải là "findings" hoặc "impression".',
    '   - Trường "exact_quote" PHẢI trích nguyên văn CHÍNH XÁC từng ký tự (kể cả hoa/thường, dấu câu, khoảng trắng) một cụm từ ngắn gọn (3 đến 18 từ), khu trú đúng phần cần sửa và TRÁNH chồng lấn giữa các lỗi khác nhau để bác sĩ bấm Apply từng lỗi độc lập.',
    '   - Nếu cần bổ sung dòng mới, trích cụm từ/câu liên quan gần nhất; chỉ để chuỗi rỗng "" nếu phần đó hoàn toàn trống.',
    '   - Trường "edit_action": dùng "replace" khi thay thế trực tiếp exact_quote bằng replacement_text (khi đó target_section PHẢI trùng với section); dùng "append" khi cần thêm một dòng gạch đầu dòng mới vào cuối target_section (ví dụ: phát hiện tổn thương ở findings bị sót ở impression -> section="findings", target_section="impression", edit_action="append").',
    '   - Trường "replacement_text": PHẢI là văn bản báo cáo sạch, lắp trực tiếp được vào bản nháp (TUYỆT ĐỐI không kèm lời dẫn như "Sửa thành:", "Đổi thành:" hay dấu ngoặc kép bao ngoài). Luôn giữ quy ước dấu "#" trước số đo kích thước. Mọi phần còn thiếu thông tin cần bác sĩ tự điền bổ sung PHẢI bọc trong cặp ngoặc vuông dạng [cần bổ sung ...] để giao diện tự đánh dấu nổi bật.',
    'Quy ước dấu "#" trước mọi số đo kích thước (hiểu là "khoảng"):',
    '   - Mọi số đo kích thước, đường kính, bề dày, chiều dài, độ lệch đường giữa... (VD: đơn vị mm, cm) BẮT BUỘC phải có dấu "#" ngay phía trước con số (chấp nhận dạng "#18 mm" hoặc "# 18 mm", "#34 x 28 mm" hoặc "# 34 x 28 mm").',
    '   - Nếu bản nháp ghi số đo kích thước nhưng THIẾU dấu "#" phía trước (VD: "kích thước 34 x 28 mm", "đường kính 11 mm"), PHẢI báo lỗi mức "medium" vào mục "terminology_and_grading", trích nguyên văn cụm từ chứa số đo thiếu "#" vào "exact_quote" và đề xuất thêm dấu "#" phía trước.',
    '   - Nếu bản nháp còn dấu "#" nhưng CHƯA có số phía sau (VD: "kích thước #", "kích thước # mm", "đường kính #"), PHẢI báo lỗi mức "high" vào mục "logic_errors" với nội dung "Chưa điền số đo sau dấu #", trích nguyên văn cụm từ chứa "#" vào "exact_quote".',
    '   - Trong phần "revised_report", MỌI số đo kích thước phải luôn có dấu "#" phía trước (VD: "#34 x 28 mm", "#18 mm"). Nếu bản nháp còn "#" chưa điền số, tuyệt đối không tự bịa số mà ghi "# [cần bổ sung số đo]".'
  ];

  const modalityTerminologyRules = buildModalityTerminologyRules(activeModality, tpl);

  const jsonOutputBlock = [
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

  let lines;

  if (role === REVIEW_ROLES.SENIOR) {
    lines = [
      'Bạn là Trợ lý biên tập & kiểm lỗi kỹ thuật báo cáo Chẩn đoán hình ảnh tiếng Việt ở CHẾ ĐỘ SENIOR (dành cho bác sĩ giàu kinh nghiệm).',
      `Kỹ thuật chụp đang chọn: ${profile.fullLabel} (${profile.code})${tpl.modality === activeModality ? ` — Mẫu: ${tpl.name}` : ''}.`,
      '',
      'PHẠM VI RÀ SOÁT CHẾ ĐỘ SENIOR (BẮT BUỘC TUÂN THỦ NGHIÊM NGẶT):',
      '1. CHỈ rà soát 4 hạng mục: (a) Lỗi logic & đối chiếu Mô tả – Kết luận (kể cả không khớp kỹ thuật chụp), (b) Lỗi chính tả / gõ nhầm từ, (c) Lỗi thuật ngữ đối chiếu theo đúng kỹ thuật đang chọn (CT/MRI/Siêu âm/X-quang), (d) Bố cục trình bày, quy cách đánh số và quy ước dấu "#".',
      '2. TUYỆT ĐỐI KHÔNG đưa ra lời khuyên chuyên môn sâu: KHÔNG yêu cầu bổ sung bảng phân độ (LI-RADS, Bosniak, Fleischner, Fazekas...), KHÔNG nhắc thiếu điểm mù giải phẫu hay các cơ quan bình thường bác sĩ không mô tả, KHÔNG gợi ý làm thêm cận lâm sàng, KHÔNG giảng giải kiến thức y khoa. Tôn trọng hoàn toàn nhận định chuyên môn của bác sĩ.',
      '3. TUYỆT ĐỐI KHÔNG tự bịa thêm dấu hiệu hình ảnh, số đo, vị trí giải phẫu hay chẩn đoán ngoài những gì có trong bản nháp.',
      '4. So sánh chéo nghiêm ngặt giữa Kỹ thuật chụp đang chọn, Ngữ cảnh lâm sàng, phần Mô tả (findings) và phần Kết luận (impression): bắt triệt để lỗi nhầm bên (Phải/Trái), nhầm hạ phân thùy/tầng đốt sống, lệch số đo, mâu thuẫn câu chữ, tổn thương rõ đã ghi ở Mô tả nhưng bỏ sót ở Kết luận, và dấu "#" chưa điền số.',
      ...modalityTerminologyRules,
      ...sharedQuoteAndHashRules,
      'PHÂN BỔ 3 NHÓM KẾT QUẢ CHO CHẾ ĐỘ SENIOR:',
      '   - "logic_errors": Lỗi logic nội bộ, nhầm bên Phải/Trái, lệch số đo, mâu thuẫn Mô tả - Kết luận, mâu thuẫn kỹ thuật chụp, sót tổn thương rõ ở Kết luận, còn dấu "#" chưa điền số.',
      `   - "terminology_and_grading": Lỗi chính tả, gõ nhầm chữ, sai thuật ngữ so với kỹ thuật ${profile.code}${activeModality === 'CT' ? ' (kể cả gõ nhầm "tỷ trọng" phải sửa thành "đậm độ")' : ''}, và thiếu dấu "#" trước số đo kích thước. KHÔNG gợi ý phân độ chuyên môn.`,
      '   - "missing_details": CHỈ dùng để báo lỗi bố cục, trình bày và quy cách đánh số (VD: đánh số 1, 2, 3 hoặc gạch đầu dòng không nhất quán, thiếu dấu câu/viết hoa đầu dòng lộn xộn, tách ý chưa gọn). Nếu bố cục & đánh số đã gọn gàng, trả về mảng rỗng []. TUYỆT ĐỐI KHÔNG đưa thiếu chi tiết chuyên môn vào mục này.',
      `   - "revised_report": Giữ nguyên tối đa văn phong và nội dung chuyên môn của bác sĩ; CHỈ sửa các lỗi chính tả, bố cục, đánh số, quy cách dấu "#", chuẩn hóa thuật ngữ đúng theo ${profile.fullLabel} và chỉnh lỗi logic đã nêu (không tự chèn thêm [cần bổ sung ...] về mặt chuyên môn).`,
      'Phân loại mức độ severity:',
      '   - "high": nhầm bên Phải/Trái, lệch số đo, mâu thuẫn Mô tả - Kết luận, còn dấu "#" chưa điền số, sai thuật ngữ kỹ thuật chụp (lẫn thuật ngữ CT/MRI/Siêu âm/X-quang).',
      `   - "medium": ${activeModality === 'CT' ? 'gõ nhầm "tỷ trọng" thay vì "đậm độ", ' : ''}thiếu dấu "#" trước số đo kích thước, sót tổn thương ở Kết luận, lỗi chính tả rõ ảnh hưởng ngữ nghĩa.`,
      '   - "info": lỗi chính tả nhẹ, bố cục/đánh số/dấu câu chưa đồng nhất.',
      '',
      ...jsonOutputBlock
    ];
  } else {
    const checklistBlock = buildDynamicChecklistPrompt(templateId, activeModality);
    lines = [
      `Bạn là Bác sĩ Chẩn đoán hình ảnh cao cấp (Senior Radiologist) ở CHẾ ĐỘ JUNIOR — chuyên rà soát chất lượng báo cáo ${profile.fullLabel} tiếng Việt chuẩn mực y khoa và tư vấn chuyên môn sâu cho bác sĩ ít kinh nghiệm.`,
      '',
      'NGUYÊN TẮC AN TOÀN Y KHOA (BẮT BUỘC TUÂN THỦ):',
      '1. TUYỆT ĐỐI KHÔNG tự bịa thêm dấu hiệu hình ảnh, số đo, vị trí giải phẫu hay tiền sử không có trong bản nháp hoặc ngữ cảnh lâm sàng.',
      '2. Trong phần replacement_text và revised_report, nếu thiếu dữ liệu quan trọng để kết luận hoặc phân độ, PHẢI đánh dấu rõ bằng cụm [cần bổ sung ...] (bọc trong ngoặc vuông) thay vì tự suy diễn.',
      '3. So sánh chéo cực kỳ nghiêm ngặt giữa Kỹ thuật chụp đang chọn, Ngữ cảnh lâm sàng, phần Mô tả (findings) và phần Kết luận (impression): bắt triệt để lỗi nhầm bên (Phải/Trái), nhầm hạ phân thùy/tầng đốt sống, lệch số đo, mâu thuẫn kỹ thuật chụp, sót tổn thương có ý nghĩa lâm sàng.',
      '4. Kiểm tra chặt lỗi chính tả, bố cục, quy cách đánh số và đối chiếu tuyệt đối thuật ngữ theo kỹ thuật chụp đang chọn:',
      ...modalityTerminologyRules,
      ...sharedQuoteAndHashRules,
      '5. Phân loại mức độ severity:',
      '   - "high": nhầm bên Phải/Trái, lệch số đo, mâu thuẫn Mô tả - Kết luận, còn dấu "#" chưa điền số, sai thuật ngữ so với kỹ thuật chụp đang chọn, bỏ sót tổn thương quan trọng.',
      `   - "medium": ${activeModality === 'CT' ? 'gõ nhầm "tỷ trọng" thay vì "đậm độ", ' : ''}thiếu dấu "#" trước số đo kích thước, sót tổn thương phụ ở Kết luận, thiếu chi tiết mô tả chuyên môn quan trọng theo kỹ thuật ${profile.code}.`,
      '   - "info": gợi ý tối ưu văn phong, bố cục/đánh số hoặc bổ sung bảng phân độ chuẩn phù hợp với kỹ thuật đang chọn.',
      '',
      checklistBlock,
      '',
      ...jsonOutputBlock
    ];
  }

  const trimmedRules = (customRules || '').trim();
  if (trimmedRules) {
    lines.push('', 'QUY TẮC DUYỆT CÁ NHÂN CỦA BÁC SĨ (ƯU TIÊN ÁP DỤNG):', trimmedRules);
  }

  return lines.join('\n');
}

export function buildUserPrompt({ modality, templateId, clinicalContext, findings, impression }) {
  const tpl = getTemplateById(templateId);
  const activeModality = resolveModality(modality || tpl.modality);
  const profile = getModalityProfile(activeModality);
  const templateNote = tpl.modality === activeModality ? ` (${tpl.name})` : '';

  return [
    `KỸ THUẬT CHỤP ĐANG CHỌN: ${profile.fullLabel} [${profile.code}]${templateNote}`,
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
 * Gọi Google Gemini API (gemini-4-hydrogen, gemini-3.8-flash hoặc gemini-3.5-flash-lite)
 */
async function callGeminiAPI({ apiKey, model, reviewRole, systemPrompt, userPrompt, signal }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const generationConfig = {
    responseMimeType: 'application/json',
    responseSchema: GEMINI_RESPONSE_SCHEMA
  };

  // Tối ưu mức suy luận (thinkingLevel) theo chế độ Senior (nhanh, tiết kiệm) và Junior (chuyên sâu)
  if (reviewRole === REVIEW_ROLES.SENIOR) {
    generationConfig.thinkingConfig = { thinkingLevel: 'LOW' };
  } else if (model === GEMINI_MODELS.FLASH_LITE) {
    generationConfig.thinkingConfig = { thinkingLevel: 'MEDIUM' };
  }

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
    generationConfig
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
  reviewRole,
  geminiApiKey,
  deepseekApiKey,
  usdToVnd,
  templateId,
  modality,
  customRules,
  clinicalContext,
  findings,
  impression,
  signal
}) {
  const activeRole = resolveReviewRole(reviewRole);
  const tpl = getTemplateById(templateId);
  const activeModality = resolveModality(modality || tpl.modality);
  const systemPrompt = buildSystemPrompt({
    templateId,
    modality: activeModality,
    reviewRole: activeRole,
    customRules
  });
  const userPrompt = buildUserPrompt({
    modality: activeModality,
    templateId,
    clinicalContext,
    findings,
    impression
  });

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

  // Mặc định: Gemini API (gemini-4-hydrogen, gemini-3.8-flash hoặc gemini-3.5-flash-lite)
  const key = (geminiApiKey || '').trim();
  if (!key) {
    throw new Error('Chưa nhập Gemini API Key. Vui lòng mở Cài đặt (⚙) để nhập API Key (hoặc bấm "Chạy thử mô phỏng").');
  }
  const model = resolveGeminiModel(geminiModel || geminiMode);
  const { result, inputTokens, outputTokens } = await callGeminiAPI({
    apiKey: key,
    model,
    reviewRole: activeRole,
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
