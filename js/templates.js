/**
 * js/templates.js
 * Bộ mẫu báo cáo CĐHA (CT, MRI, Siêu âm, X-quang) chuẩn văn phong Việt Nam,
 * hồ sơ thuật ngữ theo từng kỹ thuật chụp & Checklist động theo cơ quan để tối ưu token.
 *
 * Cách thêm mẫu mới: chỉ cần thêm 1 object mới vào mảng REPORT_TEMPLATES.
 */

export const MODALITIES = {
  CT: 'CT',
  MRI: 'MRI',
  US: 'US',
  XR: 'XR'
};

export const MODALITY_PROFILES = {
  CT: {
    code: 'CT',
    label: 'CT',
    shortLabel: 'CT',
    fullLabel: 'Cắt lớp vi tính (CT)',
    preferredTerms:
      'giảm đậm độ / đồng đậm độ / tăng đậm độ, trị số HU (Hounsfield), đậm độ dịch/mỡ/mô mềm/vôi/khí, thuốc cản quang (iod), ngấm thuốc cản quang theo các thì (không tiêm, động mạch, tĩnh mạch cửa, tĩnh mạch, muộn/bài tiết), thải thuốc (washout), cửa sổ nhu mô/trung thất/phổi/xương, kính mờ (GGO), đông đặc, sỏi cản quang.',
    unitConvention:
      'QUY ƯỚC TẠI ĐƠN VỊ CHO CT: Thuật ngữ chuẩn DUY NHẤT là "đậm độ" (KHÔNG dùng "tỷ trọng"/"tỉ trọng"). Nếu bản nháp ghi "tỷ trọng", BẮT BUỘC báo lỗi mức "medium" vào "terminology_and_grading" và đề xuất đổi thành "đậm độ"; tuyệt đối không dùng "tỷ trọng" trong gợi ý hay revised_report.',
    forbiddenTerms:
      'Thuật ngữ MRI ("tín hiệu", T1W/T2W/FLAIR/STIR/DWI/ADC/SWI/PD-FS, "hạn chế khuếch tán", "thuốc đối quang từ/Gadolinium"); thuật ngữ Siêu âm ("giảm âm", "tăng âm", "đồng âm", "trống âm", "hồi âm", "bóng cản âm", "tăng sáng phía sau", "Doppler"); thuật ngữ X-quang quy ước lệch ngữ cảnh.',
    aiGuidance:
      'Mọi nhận xét, gợi ý bổ sung, replacement_text và revised_report PHẢI dùng 100% thuật ngữ CT (đậm độ, HU, thuốc cản quang, các thì tiêm thuốc CT, cửa sổ CT). Không đòi hỏi đánh giá các chuỗi xung MRI hay dấu hiệu siêu âm như thể đang đọc trên phương tiện đó.',
    fallbackGradings: ['LI-RADS / Bosniak (Bụng)', 'Fleischner / Lung-RADS (Ngực)', 'ASPECTS / Marshall / Fisher (Sọ)'],
    fallbackChecklist: [
      'Đối chiếu đúng thuật ngữ CT: dùng "đậm độ" (HU), ngấm thuốc cản quang theo các thì; bắt lỗi nếu dùng "tỷ trọng" hoặc nhầm sang từ MRI/Siêu âm.',
      'Đánh giá đầy đủ vị trí giải phẫu (Phải/Trái), kích thước (có dấu "#"), đậm độ, bờ, tính chất ngấm thuốc cản quang (nếu có tiêm) và hiệu ứng choán chỗ.',
      'Kiểm tra các cấu trúc lân cận, hạch vùng, dịch/khí tự do và các điểm mù giải phẫu trong trường chụp CT (cửa sổ xương, đáy phổi/rìa lát cắt).'
    ]
  },
  MRI: {
    code: 'MRI',
    label: 'MRI',
    shortLabel: 'MRI',
    fullLabel: 'Cộng hưởng từ (MRI)',
    preferredTerms:
      'giảm tín hiệu / đồng tín hiệu / tăng tín hiệu / trống tín hiệu (flow void) trên từng chuỗi xung cụ thể (T1W, T2W, FLAIR, STIR, PD-FS, T2-FS, T1W-FS, DWI/ADC, SWI/T2*, in-phase/out-of-phase), hạn chế khuếch tán trên DWI/ADC, thuốc đối quang từ (Gadolinium), ngấm thuốc đối quang từ (đồng nhất, viền, nốt, màng não, động học thì động mạch/tĩnh mạch/muộn).',
    unitConvention:
      'QUY ƯỚC CHO MRI: Luôn mô tả theo "tín hiệu" gắn với tên chuỗi xung cụ thể (T1W, T2W, FLAIR, STIR, DWI/ADC, SWI...) và dùng "thuốc đối quang từ" (không gọi là "thuốc cản quang").',
    forbiddenTerms:
      'Thuật ngữ CT ("đậm độ", "tỷ trọng/tỉ trọng", trị số HU, "thuốc cản quang", "sỏi cản quang", "cửa sổ xương/nhu mô"); thuật ngữ Siêu âm ("giảm âm", "tăng âm", "đồng âm", "trống âm", "hồi âm", "bóng cản âm", "Doppler"); thuật ngữ X-quang ("đám mờ/quá sáng" mô tả nhu mô).',
    aiGuidance:
      'Mọi nhận xét, gợi ý bổ sung, replacement_text và revised_report PHẢI dùng 100% thuật ngữ MRI (tín hiệu trên từng chuỗi xung, DWI/ADC, SWI, thuốc đối quang từ). TUYỆT ĐỐI KHÔNG sửa sang "đậm độ" hay nhắc HU/thuốc cản quang của CT.',
    fallbackGradings: ['Fazekas / MTA (Sọ não)', 'Pfirrmann / Modic / Meyerding (Cột sống)', 'PI-RADS / O-RADS / LI-RADS MRI / Stoller'],
    fallbackChecklist: [
      'Đối chiếu đúng thuật ngữ MRI: dùng "tín hiệu" trên từng chuỗi xung (T1W, T2W, FLAIR, STIR, PD-FS, DWI/ADC, SWI) và "thuốc đối quang từ"; bắt lỗi mức high nếu dùng "đậm độ/tỷ trọng" của CT hoặc "giảm âm/tăng âm" của siêu âm.',
      'Đánh giá vị trí (Phải/Trái), kích thước (có dấu "#"), đặc điểm tín hiệu trên các chuỗi xung chính, hạn chế khuếch tán (DWI/ADC) và tính chất ngấm thuốc đối quang từ (nếu có tiêm).',
      'Kiểm tra cấu trúc lân cận, chèn ép thần kinh/mạch máu và điểm mù trong trường chụp MRI.'
    ]
  },
  US: {
    code: 'US',
    label: 'Siêu âm',
    shortLabel: 'Siêu âm',
    fullLabel: 'Siêu âm (Ultrasound)',
    preferredTerms:
      'trống âm (anechoic), giảm âm (hypoechoic), đồng âm (isoechoic), tăng âm (hyperechoic), hỗn hợp âm, cấu trúc hồi âm đồng nhất/không đồng nhất, bóng cản âm / bóng lưng (acoustic shadowing), tăng sáng / tăng âm phía sau (posterior acoustic enhancement), bờ đều/không đều, giới hạn rõ/không rõ, phổ Doppler màu / Doppler năng lượng / Doppler xung (tăng sinh mạch, RI, PI).',
    unitConvention:
      'QUY ƯỚC CHO SIÊU ÂM: Dùng chuẩn hệ thuật ngữ hồi âm (trống âm, giảm âm, đồng âm, tăng âm, hỗn hợp âm), bóng cản âm, tăng sáng phía sau và tín hiệu mạch trên Doppler màu/xung.',
    forbiddenTerms:
      'Thuật ngữ CT ("đậm độ", "tỷ trọng/tỉ trọng", HU, "ngấm thuốc cản quang", "thì động mạch/tĩnh mạch cửa", "cửa sổ xương"); thuật ngữ MRI ("tín hiệu T1W/T2W/FLAIR/STIR", "hạn chế khuếch tán DWI/ADC", "thuốc đối quang từ").',
    aiGuidance:
      'Mọi nhận xét, gợi ý bổ sung, replacement_text và revised_report PHẢI dùng 100% thuật ngữ siêu âm (hồi âm, bóng cản âm, tăng sáng phía sau, Doppler). KHÔNG bắt lỗi từ "giảm âm/tăng âm/trống âm" và KHÔNG gợi ý đổi sang "đậm độ" hay "tín hiệu".',
    fallbackGradings: ['TI-RADS (Tuyến giáp)', 'BI-RADS (Tuyến vú)', 'O-RADS US (Phụ khoa)', 'Gan nhiễm mỡ độ I-III'],
    fallbackChecklist: [
      'Đối chiếu đúng thuật ngữ Siêu âm: dùng hồi âm (trống âm, giảm âm, đồng âm, tăng âm, hỗn hợp âm), bóng cản âm, tăng sáng phía sau, Doppler màu/xung; bắt lỗi mức high nếu dùng "đậm độ/tỷ trọng/ngấm thuốc" của CT hoặc "tín hiệu T1W/T2W" của MRI.',
      'Mô tả đầy đủ vị trí (Phải/Trái), kích thước (có dấu "#"), bờ, cấu trúc hồi âm, bóng cản/tăng sáng sau và tình trạng tăng sinh mạch Doppler (nếu khảo sát).',
      'Đánh giá dịch tự do, hạch lân cận và phân độ siêu âm tương ứng (TI-RADS, BI-RADS, O-RADS US...) nếu phù hợp.'
    ]
  },
  XR: {
    code: 'XR',
    label: 'X-quang',
    shortLabel: 'X-quang',
    fullLabel: 'X-quang quy ước (X-ray)',
    preferredTerms:
      'đám mờ / nốt mờ / mờ thuần nhất / mờ không thuần nhất / tổn thương kẽ / tổn thương phế nang, hình quá sáng, góc sườn hoành tù/nhọn, chỉ số tim ngực (CTR), bóng trung thất, tràn dịch/tràn khí màng phổi, đường gãy xương, di lệch, ổ tiêu xương, đặc xương, hẹp khe khớp, gai xương, xơ xương dưới sụn, mức nước - hơi, liềm hơi dưới hoành, hình cản quang.',
    unitConvention:
      'QUY ƯỚC CHO X-QUANG: Mô tả theo đậm độ/bóng mờ - hình quá sáng trên phim X-quang quy ước, bờ tim/trung thất, góc sườn hoành, đường gãy xương/khe khớp, mức nước - hơi, hình cản quang.',
    forbiddenTerms:
      'Thuật ngữ chuyên biệt CT ("trị số HU", "ngấm thuốc cản quang thì động mạch/tĩnh mạch", "lát cắt mỏng/kính mờ GGO trên CT"); thuật ngữ MRI ("tín hiệu T1W/T2W/FLAIR/STIR", "DWI/ADC", "phù tủy xương trên STIR", "rách sụn chêm/ACL"); thuật ngữ Siêu âm ("giảm âm", "tăng âm", "trống âm", "bóng cản âm", "Doppler").',
    aiGuidance:
      'Mọi nhận xét, gợi ý bổ sung, replacement_text và revised_report PHẢI bám sát thuật ngữ và giới hạn khảo sát của X-quang quy ước. Không yêu cầu mô tả các cấu trúc hoặc đặc tính chỉ đánh giá được trên CT/MRI/Siêu âm.',
    fallbackGradings: ['Kellgren-Lawrence (Thoái hóa khớp)', 'Chỉ số tim ngực (CTR)', 'Phân loại gãy xương (AO/Salter-Harris)'],
    fallbackChecklist: [
      'Đối chiếu đúng thuật ngữ X-quang quy ước (đám mờ, nốt mờ, hình quá sáng, góc sườn hoành, CTR, đường gãy xương, hẹp khe khớp, mức nước - hơi, hình cản quang); bắt lỗi mức high nếu dùng thuật ngữ MRI/Siêu âm hoặc động học thuốc CT.',
      'Kiểm tra tính nhất quán bên Phải/Trái, vùng giải phẫu, kích thước (có dấu "#") và đối chiếu đầy đủ Mô tả – Kết luận.',
      'Rà soát các điểm mù trên X-quang (đỉnh phổi, vùng sau tim, góc sườn hoành, vòm hoành, khung xương và phần mềm thành ngực/cạnh khớp).'
    ]
  }
};

export function resolveModality(modality) {
  const normalized = String(modality || '').toUpperCase().trim();
  if (Object.prototype.hasOwnProperty.call(MODALITY_PROFILES, normalized)) {
    return normalized;
  }
  return MODALITIES.CT;
}

export function getModalityProfile(modality) {
  return MODALITY_PROFILES[resolveModality(modality)];
}

export const REPORT_TEMPLATES = [
  {
    id: 'ct_brain',
    name: 'CT Sọ não',
    modality: 'CT',
    modalityBadge: 'CT Sọ',
    gradingSystems: ['ASPECTS', 'Marshall', 'Fisher (SAH)', 'ICH Score'],
    checklistItems: [
      'Thuật ngữ CT chuẩn tại đơn vị: dùng "đậm độ" (giảm/đồng/tăng đậm độ, HU). KHÔNG dùng "tỷ trọng" (bắt buộc báo lỗi sửa thành "đậm độ" nếu gõ nhầm), không dùng từ siêu âm (giảm âm) hay MRI (tăng tín hiệu).',
      'Đánh giá phân biệt chất xám - chất trắng, dấu hiệu nhồi máu sớm (ASPECTS) hoặc chảy máu nội sọ (vị trí, thể tích ABC/2, tràn máu não thất).',
      'Đường giữa lệch mấy mm sang phải/trái, dấu hiệu thoát vị não, chèn ép bể đáy.',
      'Hệ thống não thất (giãn/xẹp/cân đối), khoang dưới nhện.',
      'Điểm mù giải phẫu: xoang tĩnh mạch màng cứng, xoang cạnh mũi, xương chũm, hốc mắt, nền sọ và phần mềm da đầu.'
    ],
    defaultContext: 'CT sọ não không tiêm thuốc cản quang',
    findings:
`- Nhu mô não trên và dưới lều: không thấy bất thường đậm độ khu trú. Phân biệt chất xám - chất trắng bình thường.
- Không thấy hình ảnh tụ máu ngoài màng cứng, dưới màng cứng hay xuất huyết khoang dưới nhện.
- Hệ thống não thất: không giãn, không đè đẩy, cân đối hai bên.
- Đường giữa không lệch. Các bể đáy thông thoáng.
- Cửa sổ xương: không thấy đường vỡ xương vòm sọ và nền sọ.
- Các xoang cạnh mũi và tế bào chũm hai bên: sáng đều.`,
    impression: `- Hiện tại chưa thấy hình ảnh tổn thương nhu mô não hay xuất huyết nội sọ trên phim CT sọ não không tiêm thuốc.`
  },

  {
    id: 'ct_chest',
    name: 'CT Ngực',
    modality: 'CT',
    modalityBadge: 'CT Ngực',
    gradingSystems: ['Fleischner 2017', 'Lung-RADS', 'IASLC (Hạch trung thất)', 'Wells/PESI (PE)'],
    checklistItems: [
      'Thuật ngữ CT chuẩn tại đơn vị: nốt đặc / bán đặc / kính mờ (GGO), đông đặc, xơ dải, giãn phế quản, đậm độ mô mềm/mỡ/vôi. KHÔNG dùng "tỷ trọng" (bắt buộc báo lỗi sửa thành "đậm độ" nếu gõ nhầm).',
      'Mô tả nốt phổi: vị trí (thùy/phân thùy, Phải/Trái), kích thước trung bình (mm), bờ (đều/tua gai), vôi hóa/tạo hang -> áp dụng Fleischner 2017 hoặc Lung-RADS.',
      'Đường thở lớn (khí quản, phế quản gốc), màng phổi (tràn dịch/tràn khí, dày màng phổi).',
      'Trung thất: kích thước hạch theo trục ngắn (mm) và nhóm hạch, mạch máu lớn (động mạch chủ, động mạch phổi), màng ngoài tim.',
      'Điểm mù giải phẫu: tuyến giáp, vùng nách, tuyến vú, tuyến thượng thận hai bên, phần trên gan và thân đốt sống ngực.'
    ],
    defaultContext: 'CT lồng ngực có/không tiêm thuốc cản quang',
    findings:
`- Nhu mô phổi hai bên: không thấy tổn thương đông đặc, kính mờ hay nốt/khối khu trú.
- Cây khí - phế quản: thông thoáng, không hẹp tắc lòng phế quản lớn.
- Màng phổi hai bên: không thấy tràn dịch, không thấy tràn khí màng phổi.
- Trung thất: tim kích thước bình thường, không tràn dịch màng ngoài tim. Các mạch máu lớn kích thước bình thường. Không thấy hạch to bệnh lý trung thất và rốn phổi hai bên.
- Thành ngực và khung xương lồng ngực: không thấy tổn thương tiêu xương hay đặc xương bất thường.
- Vùng ranh giới bụng cao (gan, tuyến thượng thận): chưa thấy bất thường rõ.`,
    impression: `- Hiện tại chưa thấy tổn thương khu trú nhu mô phổi hay hạch to trung thất trên phim CT ngực.`
  },

  {
    id: 'ct_abdomen',
    name: 'CT Bụng - Chậu',
    modality: 'CT',
    modalityBadge: 'CT Bụng',
    gradingSystems: ['LI-RADS (Gan)', 'Bosniak 2019 (Nang thận)', 'CTSI/Balthazar (Viêm tụy)', 'O-RADS CT'],
    checklistItems: [
      'Thuật ngữ CT chuẩn tại đơn vị: giảm/đồng/tăng đậm độ (HU), ngấm thuốc theo các thì (động mạch, tĩnh mạch cửa, muộn). KHÔNG dùng "tỷ trọng" (bắt buộc báo lỗi sửa thành "đậm độ" nếu gõ nhầm), tuyệt đối không dùng từ siêu âm ("giảm âm", "tăng âm") hay MRI.',
      'Khối u gan (nếu có xơ gan/viêm gan B): kích thước, hạ phân thùy, ngấm thuốc mạnh thì động mạch (APHE), thải thuốc (washout), vỏ bao, huyết khối tĩnh mạch cửa -> phân độ LI-RADS.',
      'Tổn thương dạng nang thận: độ dày vách/thành, số lượng vách, nốt ngấm thuốc -> phân độ Bosniak 2019.',
      'Đường mật trong/ngoài gan, túi mật, tụy (ống tụy chính, thâm nhiễm quanh tụy), lách, tuyến thượng thận, ống tiêu hóa (ruột thừa, đại tràng).',
      'Dịch tự do ổ bụng, khí tự do, hạch ổ bụng - sau phúc mạc, mạch máu mạc treo và điểm mù (đáy phổi hai bên, khung xương chậu - cột sống, thoát vị thành bụng).'
    ],
    defaultContext: 'CT bụng - chậu có tiêm thuốc cản quang 3 thì',
    findings:
`- Gan: kích thước bình thường, bờ đều, nhu mô đồng nhất, không thấy khối khu trú bất thường. Tĩnh mạch cửa thông thoáng.
- Đường mật trong và ngoài gan: không giãn, không thấy sỏi cản quang. Túi mật: thành không dày, không thấy sỏi.
- Tụy: kích thước và đậm độ nhu mô bình thường, ống tụy chính không giãn, không thâm nhiễm mỡ quanh tụy.
- Lách: kích thước bình thường, nhu mô đồng nhất.
- Thận hai bên: kích thước và vị trí bình thường, nhu mô ngấm thuốc đều, đài bể thận và niệu quản hai bên không giãn, không thấy sỏi cản quang.
- Tuyến thượng thận hai bên: không thấy khối khu trú.
- Bàng quang: thành không dày, không thấy sỏi.
- Ống tiêu hóa: không thấy dày thành khu trú hay dấu hiệu tắc ruột. Ruột thừa: không thấy hình ảnh viêm ruột thừa cấp.
- Ổ bụng: không thấy dịch tự do, không thấy khí tự do, không thấy hạch to bệnh lý ổ bụng và sau phúc mạc.
- Đáy phổi hai bên và khung xương trong trường chụp: chưa thấy bất thường.`,
    impression: `- Hiện tại chưa thấy tổn thương khu trú bất thường các tạng ổ bụng trên phim CT bụng - chậu.`
  },

  {
    id: 'mri_brain',
    name: 'MRI Sọ não',
    modality: 'MRI',
    modalityBadge: 'MRI Sọ',
    gradingSystems: ['Fazekas (Chất trắng)', 'MTA / Scheltens', 'Koedam', 'DWI/ADC'],
    checklistItems: [
      'Thuật ngữ MRI chuẩn: giảm/đồng/tăng tín hiệu trên từng chuỗi xung cụ thể (T1W, T2W, FLAIR, DWI/ADC, SWI/T2*); không dùng từ "đậm độ/tỷ trọng" của CT hay "giảm âm" của siêu âm.',
      'Kiểm tra bắt buộc chuỗi xung DWI/ADC (có hạn chế khuếch tán hay không) và SWI/T2* (vi xuất huyết, lắng đọng hemosiderin).',
      'Đánh giá thoái hóa chất trắng theo thang điểm Fazekas (0-3) và teo hồi hải mã MTA nếu bệnh nhân lớn tuổi/sa sút trí tuệ.',
      'Nếu có tiêm thuốc đối quang từ (Gadolinium): mô tả tính chất ngấm thuốc (đồng nhất, viền, nốt, màng não).',
      'Điểm mù giải phẫu: tuyến yên - vùng hố yên, góc cầu tiểu não - dây thần kinh sọ, xoang tĩnh mạch màng cứng, hốc mắt và nền sọ.'
    ],
    defaultContext: 'MRI sọ não không/có tiêm thuốc đối quang từ',
    findings:
`- Nhu mô não trên và dưới lều: không thấy bất thường tín hiệu khu trú trên các chuỗi xung T1W, T2W và FLAIR.
- Chuỗi xung DWI/ADC: không thấy ổ hạn chế khuếch tán cấp tính.
- Chuỗi xung SWI/T2*: không thấy ổ xuất huyết hay vi xuất huyết nhu mô não.
- Hệ thống não thất: không giãn, cân đối hai bên. Đường giữa không lệch.
- Vùng hố yên - tuyến yên và góc cầu tiểu não hai bên: chưa thấy bất thường.
- Các mạch máu lớn đa giác Willis (MRA TOF nếu chụp): không thấy phình hay hẹp tắc.
- Các xoang cạnh mũi và tế bào chũm hai bên: sáng đều.`,
    impression: `- Hiện tại chưa thấy tổn thương khu trú nhu mô não hay nhồi máu não cấp trên phim MRI sọ não.`
  },

  {
    id: 'mri_lumbar',
    name: 'MRI Cột sống thắt lưng',
    modality: 'MRI',
    modalityBadge: 'MRI CSTL',
    gradingSystems: ['Pfirrmann (Thoái hóa đĩa)', 'Modic I/II/III', 'Meyerding (Trượt ĐS)', 'Lee / Schizas (Hẹp ống sống)'],
    checklistItems: [
      'Thuật ngữ MRI chuẩn: giảm/tăng tín hiệu T1W, T2W, STIR; phân biệt rõ phồng đĩa đệm (bulging) vs lồi/thoát vị đĩa đệm (protrusion/extrusion/sequestration) theo đồng thuận Bắc Mỹ.',
      'Kiểm tra từng tầng L1-L2 đến L5-S1: vị trí thoát vị (trung tâm, cạnh trung tâm P/T, trong lỗ liên hợp, ngoài lỗ liên hợp), mức độ hẹp ống sống và hẹp lỗ liên hợp (chèn ép rễ thần kinh nào, bên Phải hay Trái).',
      'Thân đốt sống: xẹp lún (cấp có phù tủy STIR hay cũ), trượt đốt sống (độ Meyerding), biến đổi mâm đốt sống Modic I/II/III.',
      'Chóp tủy (ngang mức đốt sống nào), chùm đuôi ngựa, dây chằng vàng, khớp liên mấu.',
      'Điểm mù giải phẫu: động mạch chủ bụng, thận hai bên, khớp cùng - chậu, cơ thắt lưng chậu và hố chậu.'
    ],
    defaultContext: 'MRI cột sống thắt lưng không tiêm thuốc',
    findings:
`- Đường cong sinh lý cột sống thắt lưng: bình thường, không thấy trượt đốt sống.
- Thân các đốt sống thắt lưng: chiều cao bình thường, tín hiệu tủy xương đồng nhất trên T1W, T2W và STIR, không thấy xẹp đốt sống.
- Đĩa đệm các tầng:
  + L1-L2, L2-L3, L3-L4: tín hiệu bình thường, không lồi thoát vị, không hẹp ống sống và lỗ liên hợp hai bên.
  + L4-L5: không thấy lồi thoát vị đĩa đệm, không hẹp ống sống và lỗ liên hợp hai bên.
  + L5-S1: không thấy lồi thoát vị đĩa đệm, không hẹp ống sống và lỗ liên hợp hai bên.
- Chóp tủy nằm ngang mức L1, tín hiệu đồng nhất. Các rễ thần kinh chùm đuôi ngựa phân bố đều, không bị chèn ép.
- Phần mềm cạnh sống và vùng khớp cùng - chậu trong trường chụp: chưa thấy bất thường.`,
    impression: `- Hiện tại chưa thấy thoát vị đĩa đệm hay chèn ép rễ thần kinh rõ trên phim MRI cột sống thắt lưng.`
  },

  {
    id: 'mri_knee',
    name: 'MRI Khớp gối',
    modality: 'MRI',
    modalityBadge: 'MRI Gối',
    gradingSystems: ['Stoller (Sụn chêm 1-3)', 'Rách dây chằng độ I-III', 'Outerbridge / ICRS (Sụn khớp)'],
    checklistItems: [
      'Xác định rõ khớp gối PHẢI hay TRÁI xuyên suốt giữa Ngữ cảnh lâm sàng, Mô tả và Kết luận.',
      'Thuật ngữ MRI chuẩn: tăng tín hiệu PD-FS/T2-FS; phân biệt thoái hóa sụn chêm độ 1-2 vs rách sụn chêm độ 3 (đường tăng tín hiệu thông ra bề mặt khớp) và kiểu rách (ngang, dọc, quai xô, rễ sụn chêm).',
      'Đánh giá đủ 4 dây chằng chính: ACL (chéo trước), PCL (chéo sau), MCL (bên trong), LCL & góc sau ngoài (PLC).',
      'Sụn khớp (chày-đùi trong/ngoài, bánh chè-ròng rọc), phù tủy xương kiểu đụng dập (bone bruise), gân tứ đầu - gân bánh chè - mỡ Hoffa.',
      'Dịch khớp, kén Baker vùng khoeo và điểm mù (khớp chày-mác trên, thần kinh mác chung, phần mềm khoeo).'
    ],
    defaultContext: 'MRI khớp gối (Phải/Trái) không tiêm thuốc',
    findings:
`- Sụn chêm trong: hình thái và tín hiệu bình thường, không thấy đường rách.
- Sụn chêm ngoài: hình thái và tín hiệu bình thường, không thấy đường rách.
- Dây chằng chéo trước (ACL) và dây chằng chéo sau (PCL): liên tục, hướng đi và tín hiệu bình thường.
- Dây chằng bên trong (MCL) và dây chằng bên ngoài (LCL): liên tục, không thấy phù nề hay rách.
- Sụn khớp và xương dưới sụn: bề mặt sụn đều, không thấy ổ phù tủy xương hay đường gãy xương kín đáo.
- Cơ chế duỗi gối (gân cơ tứ đầu đùi, xương bánh chè, gân bánh chè): bình thường.
- Dịch khớp: lượng sinh lý. Không thấy kén Baker vùng hố khoeo.`,
    impression: `- Hiện tại chưa thấy rách sụn chêm hay đứt dây chằng khớp gối trên phim MRI.`
  },

  {
    id: 'us_abdomen',
    name: 'Siêu âm Ổ bụng',
    modality: 'US',
    modalityBadge: 'SA Bụng',
    gradingSystems: ['Gan nhiễm mỡ độ I-III', 'Ứ nước thận độ I-IV', 'Phân độ nang đơn thuần'],
    checklistItems: [
      'Thuật ngữ Siêu âm chuẩn: trống âm, giảm âm, đồng âm, tăng âm, hỗn hợp âm, bóng cản âm (bóng lưng), tăng sáng phía sau, Doppler màu/xung; KHÔNG dùng "đậm độ/tỷ trọng/ngấm thuốc" của CT hay "tín hiệu" của MRI.',
      'Gan: kích thước, bờ, cấu trúc hồi âm (nhiễm mỡ/thô), tổn thương khu trú (hạ phân thùy, kích thước, hồi âm, mạch Doppler), tĩnh mạch cửa.',
      'Đường mật trong/ngoài gan (đường kính ống mật chủ), túi mật (bề dày thành, sỏi có bóng cản âm, polyp).',
      'Tụy, lách, thận hai bên (kích thước, phân biệt tủy - vỏ, sỏi, ứ nước độ I-IV), bàng quang, tuyến tiền liệt/tử cung - phần phụ.',
      'Dịch tự do ổ bụng (khoang Morison, rãnh đại tràng, túi cùng Douglas), khoang màng phổi hai bên và hạch ổ bụng.'
    ],
    defaultContext: 'Siêu âm ổ bụng tổng quát',
    findings:
`- Gan: kích thước bình thường, bờ đều, nhu mô hồi âm đồng nhất, không thấy tổn thương khu trú. Tĩnh mạch cửa không giãn, không thấy huyết khối.
- Đường mật trong và ngoài gan: không giãn, không thấy sỏi. Túi mật: kích thước bình thường, thành không dày, không thấy sỏi hay polyp.
- Tụy: kích thước bình thường, nhu mô hồi âm đồng nhất, ống tụy không giãn.
- Lách: kích thước bình thường, nhu mô hồi âm đồng nhất.
- Thận hai bên: kích thước bình thường, phân biệt tủy - vỏ rõ, đài bể thận không giãn, không thấy sỏi.
- Bàng quang: nước tiểu trong, thành đều không dày, không thấy sỏi.
- Ổ bụng: không thấy dịch tự do ổ bụng, không thấy dịch màng phổi hai bên.`,
    impression: `- Hiện tại chưa thấy hình ảnh bất thường các tạng ổ bụng trên siêu âm.`
  },

  {
    id: 'xr_chest',
    name: 'X-quang Ngực thẳng',
    modality: 'XR',
    modalityBadge: 'XQ Ngực',
    gradingSystems: ['Chỉ số tim ngực (CTR)', 'Phân loại mức độ tràn dịch / tràn khí màng phổi'],
    checklistItems: [
      'Thuật ngữ X-quang chuẩn: đám mờ, nốt mờ, mờ thuần nhất/không thuần nhất, hình quá sáng, đường mờ phổi, góc sườn hoành tù/nhọn, chỉ số tim ngực (CTR); KHÔNG dùng thuật ngữ MRI ("tín hiệu"), Siêu âm ("giảm âm/tăng âm") hay CT động học thuốc.',
      'Đánh giá hai trường phổi (đỉnh, giữa, đáy phổi Phải/Trái), rốn phổi, dấu hiệu bóng mờ (silhouette sign) và phế quản hơi.',
      'Màng phổi hai bên: góc sườn hoành, đường cong Damoiseau (tràn dịch), đường lá tạng & mất vân phổi ngoại vi (tràn khí).',
      'Tim - trung thất: chỉ số tim ngực (CTR < 0,5), vị trí khí quản, quai động mạch chủ, rốn phổi.',
      'Điểm mù X-quang ngực: đỉnh phổi, vùng sau tim, vùng dưới vòm hoành (liềm hơi), khung xương lồng ngực (xương sườn, xương đòn) và phần mềm thành ngực.'
    ],
    defaultContext: 'X-quang tim phổi thẳng (tư thế đứng PA)',
    findings:
`- Hai trường phổi: sáng đều, không thấy đám mờ khu trú hay nốt mờ bất thường.
- Rốn phổi hai bên: kích thước và hình thái bình thường.
- Màng phổi hai bên: các góc sườn hoành nhọn, không thấy tràn dịch hay tràn khí màng phổi.
- Tim và trung thất: bóng tim không to (chỉ số tim ngực < 0,5), trung thất cân đối, khí quản ở đường giữa.
- Vòm hoành hai bên: đều, không thấy liềm hơi dưới hoành.
- Khung xương lồng ngực và phần mềm thành ngực: chưa thấy bất thường.`,
    impression: `- Hiện tại chưa thấy tổn thương nhu mô phổi hay tràn dịch, tràn khí màng phổi trên phim X-quang ngực thẳng.`
  }
];

/**
 * Ca mẫu CT Bụng có sẵn các lỗi điển hình để test nhanh:
 * 1. Nhầm bên (Phải/Trái): gan phải (HPT VI) vs kết luận gan trái; thận trái vs kết luận thận phải.
 * 2. Sai thuật ngữ phương tiện: dùng "giảm âm", "tăng âm" (thuật ngữ siêu âm) trên phim CT.
 * 3. Lệch số đo giữa Mô tả (34 x 28 mm) và Kết luận (24 x 18 mm).
 * 4. Bỏ sót sỏi túi mật đã mô tả ở Findings không đưa lên Impression.
 * 5. Thiếu chi tiết động học ngấm thuốc thì tĩnh mạch cửa / muộn (washout, vỏ bao cho LI-RADS) & tình trạng tĩnh mạch cửa.
 */
export const SAMPLE_ERROR_CASE = {
  templateId: 'ct_abdomen',
  clinicalContext: 'Nam 62t, đau âm ỉ hạ sườn phải, tiền sử viêm gan B mạn, CT bụng có tiêm thuốc cản quang 3 thì',
  findings:
`- Gan: kích thước hơi lớn, bờ hơi không đều. Tại hạ phân thùy VI gan phải có khối giảm âm, bờ khá rõ, kích thước 34 x 28 mm, ngấm thuốc mạnh ở thì động mạch.
- Đường mật trong gan không giãn. Túi mật thành không dày, trong lòng có sỏi tăng âm kích thước 11 mm.
- Tụy, lách: kích thước bình thường, nhu mô đồng nhất.
- Thận trái: cực dưới có nang đơn thuần giảm đậm độ dịch đồng nhất, bờ đều, kích thước 18 mm, không có vách, không ngấm thuốc. Thận phải không thấy sỏi, không giãn đài bể thận.
- Ổ bụng: không thấy dịch tự do ổ bụng.`,
  impression:
`- Khối u gan trái kích thước 24 x 18 mm, theo dõi ung thư biểu mô tế bào gan (HCC).
- Nang đơn thuần thận phải kích thước 18 mm.`
};

/**
 * Kết quả mô phỏng khớp 100% với SAMPLE_ERROR_CASE để người dùng trải nghiệm ngay
 * toàn bộ 4 thẻ kết quả và tính năng bấm Apply sửa trực tiếp từng lỗi ngay cả trước khi nhập API Key.
 */
export const DEMO_REVIEW_RESULT = {
  summary:
    'Phát hiện 3 lỗi logic nghiêm trọng (nhầm bên Phải/Trái ở cả gan và thận, lệch số đo khối gan, sót sỏi túi mật), 2 lỗi dùng sai thuật ngữ siêu âm trên phim CT, thiếu dấu "#" trước các số đo kích thước và các chi tiết cần bổ sung để phân độ LI-RADS/Bosniak.',
  logic_errors: [
    {
      severity: 'high',
      section: 'impression',
      exact_quote: 'Khối u gan trái kích thước 24 x 18 mm',
      issue:
        'Nhầm bên giải phẫu và lệch số đo: phần Mô tả ghi tổn thương ở "hạ phân thùy VI gan phải" kích thước "34 x 28 mm", nhưng Kết luận lại ghi "gan trái" và kích thước "24 x 18 mm".',
      suggestion: 'Sửa lại đúng vị trí hạ phân thùy VI gan phải và kích thước #34 x 28 mm.',
      edit_action: 'replace',
      target_section: 'impression',
      replacement_text: 'Khối u hạ phân thùy VI gan phải, kích thước #34 x 28 mm'
    },
    {
      severity: 'high',
      section: 'impression',
      exact_quote: 'Nang đơn thuần thận phải kích thước 18 mm',
      issue:
        'Nhầm bên Phải/Trái: phần Mô tả ghi nang nằm ở "Thận trái", nhưng Kết luận ghi "thận phải".',
      suggestion: 'Đổi sang cực dưới thận trái, bổ sung dấu "#" và phân độ Bosniak I.',
      edit_action: 'replace',
      target_section: 'impression',
      replacement_text: 'Nang đơn thuần cực dưới thận trái kích thước #18 mm (Bosniak I)'
    },
    {
      severity: 'medium',
      section: 'findings',
      exact_quote: 'trong lòng có sỏi tăng âm kích thước 11 mm',
      issue:
        'Sót tổn thương giữa Mô tả và Kết luận: đã mô tả sỏi túi mật kích thước #11 mm nhưng chưa đưa vào phần Kết luận.',
      suggestion: 'Bổ sung sỏi túi mật kích thước #11 mm vào phần Kết luận.',
      edit_action: 'append',
      target_section: 'impression',
      replacement_text: '- Sỏi túi mật kích thước #11 mm.'
    }
  ],
  terminology_and_grading: [
    {
      severity: 'high',
      section: 'findings',
      exact_quote: 'khối giảm âm',
      issue:
        'Sai thuật ngữ phương tiện: "giảm âm" là thuật ngữ của siêu âm, không dùng trên phim cắt lớp vi tính (CT).',
      suggestion: 'Đổi thành "khối giảm đậm độ" (kèm trị số HU nếu đo được).',
      edit_action: 'replace',
      target_section: 'findings',
      replacement_text: 'khối giảm đậm độ'
    },
    {
      severity: 'high',
      section: 'findings',
      exact_quote: 'sỏi tăng âm',
      issue:
        'Sai thuật ngữ phương tiện: "tăng âm" là thuật ngữ siêu âm, trên CT cần dùng "tăng đậm độ" hoặc "sỏi cản quang".',
      suggestion: 'Đổi thành "sỏi tăng đậm độ" hoặc "sỏi cản quang".',
      edit_action: 'replace',
      target_section: 'findings',
      replacement_text: 'sỏi tăng đậm độ'
    },
    {
      severity: 'medium',
      section: 'findings',
      exact_quote: 'kích thước 34 x 28 mm',
      issue:
        'Thiếu dấu "#" phía trước số đo kích thước (tương tự các số đo 11 mm, 18 mm trong báo cáo).',
      suggestion: 'Thêm dấu "#" phía trước số đo kích thước (#34 x 28 mm).',
      edit_action: 'replace',
      target_section: 'findings',
      replacement_text: 'kích thước #34 x 28 mm'
    },
    {
      severity: 'info',
      section: 'findings',
      exact_quote: 'nang đơn thuần giảm đậm độ dịch đồng nhất, bờ đều, kích thước 18 mm, không có vách, không ngấm thuốc',
      issue:
        'Tổn thương nang thận đã có đủ đặc điểm lành tính, nên bổ sung phân độ Bosniak 2019 và chuẩn hóa dấu "#" trước số đo.',
      suggestion: 'Bổ sung phân độ Bosniak I và dấu "#" trước số đo 18 mm.',
      edit_action: 'replace',
      target_section: 'findings',
      replacement_text: 'nang đơn thuần giảm đậm độ dịch đồng nhất, bờ đều, kích thước #18 mm, không có vách, không ngấm thuốc (Bosniak I)'
    }
  ],
  missing_details: [
    {
      severity: 'high',
      section: 'findings',
      exact_quote: 'ngấm thuốc mạnh ở thì động mạch',
      issue:
        'Bệnh nhân có tiền sử viêm gan B mạn chụp CT 3 thì nhưng chưa mô tả động học thì tĩnh mạch cửa và thì muộn (có thải thuốc/washout, có vỏ bao/capsule hay không) để phân độ LI-RADS, đồng thời chưa ghi tình trạng huyết khối tĩnh mạch cửa.',
      suggestion:
        'Bổ sung placeholder kiểm tra tính chất thải thuốc (washout) thì tĩnh mạch cửa/muộn, vỏ bao ngấm thuốc và tình trạng tĩnh mạch cửa.',
      edit_action: 'replace',
      target_section: 'findings',
      replacement_text:
        'ngấm thuốc mạnh ở thì động mạch; [cần bổ sung tính chất thải thuốc (washout) ở thì tĩnh mạch cửa/muộn, vỏ bao ngấm thuốc và tình trạng tĩnh mạch cửa]'
    },
    {
      severity: 'medium',
      section: 'findings',
      exact_quote: 'không thấy dịch tự do ổ bụng',
      issue:
        'Chưa đề cập tình trạng hạch ổ bụng/sau phúc mạc, đường mật ngoài gan (ống mật chủ), tuyến thượng thận, bàng quang và các điểm mù (đáy phổi hai bên, khung xương).',
      suggestion:
        'Bổ sung ngắn gọn tình trạng hạch vùng rốn gan/sau phúc mạc và các cơ quan/điểm mù còn lại trong trường chụp.',
      edit_action: 'replace',
      target_section: 'findings',
      replacement_text:
        'không thấy dịch tự do ổ bụng; [cần bổ sung tình trạng hạch rốn gan/sau phúc mạc, tuyến thượng thận, ống tiêu hóa và đáy phổi/khung xương trong trường chụp]'
    }
  ],
  revised_report: {
    findings:
`- Gan: kích thước hơi lớn, bờ không đều gợi ý bệnh lý gan mạn tính. Tại hạ phân thùy VI gan phải có khối giảm đậm độ, bờ khá rõ, kích thước #34 x 28 mm, ngấm thuốc mạnh ở thì động mạch; [cần bổ sung tính chất thải thuốc (washout) ở thì tĩnh mạch cửa/muộn và vỏ bao ngấm thuốc]. Tĩnh mạch cửa: [cần bổ sung thông thoáng hay có huyết khối].
- Đường mật trong gan không giãn; [cần bổ sung đường kính ống mật chủ]. Túi mật thành không dày, trong lòng có sỏi tăng đậm độ kích thước #11 mm.
- Tụy, lách: kích thước bình thường, nhu mô đồng nhất.
- Thận trái: cực dưới có nang đơn thuần giảm đậm độ dịch đồng nhất, bờ đều, kích thước #18 mm, không vách, không ngấm thuốc (Bosniak I). Thận phải không thấy sỏi, không giãn đài bể thận.
- Ổ bụng: không thấy dịch tự do ổ bụng; [cần bổ sung tình trạng hạch rốn gan/sau phúc mạc, tuyến thượng thận, ống tiêu hóa và đáy phổi/khung xương trong trường chụp].`,
    impression:
`1. Khối u hạ phân thùy VI gan phải, kích thước #34 x 28 mm, ngấm thuốc mạnh thì động mạch trên nền bệnh nhân viêm gan B mạn — theo dõi HCC [cần bổ sung phân độ LI-RADS sau khi đánh giá washout và tĩnh mạch cửa].
2. Sỏi túi mật kích thước #11 mm, chưa thấy dấu hiệu viêm túi mật cấp.
3. Nang đơn thuần cực dưới thận trái kích thước #18 mm (Bosniak I).`
  }
};

/**
 * Kết quả mô phỏng ở chế độ Senior: chỉ rà soát logic, chính tả, thuật ngữ phương tiện ("đậm độ")
 * và quy cách dấu "#" / bố cục, KHÔNG can thiệp góp ý chuyên môn sâu.
 */
export const DEMO_REVIEW_RESULT_SENIOR = {
  summary:
    '[Chế độ Senior] Phát hiện 3 lỗi logic (nhầm bên Phải/Trái ở gan & thận, lệch số đo khối gan, sót sỏi túi mật ở Kết luận), 2 lỗi sai thuật ngữ phương tiện và thiếu dấu "#" trước các số đo kích thước.',
  logic_errors: [
    {
      severity: 'high',
      section: 'impression',
      exact_quote: 'Khối u gan trái kích thước 24 x 18 mm',
      issue:
        'Nhầm bên và lệch số đo: Mô tả ghi ở "hạ phân thùy VI gan phải" kích thước "34 x 28 mm", nhưng Kết luận ghi "gan trái" và "24 x 18 mm".',
      suggestion: 'Chỉnh lại đúng hạ phân thùy VI gan phải và kích thước #34 x 28 mm.',
      edit_action: 'replace',
      target_section: 'impression',
      replacement_text: 'Khối u hạ phân thùy VI gan phải kích thước #34 x 28 mm'
    },
    {
      severity: 'high',
      section: 'impression',
      exact_quote: 'Nang đơn thuần thận phải kích thước 18 mm',
      issue: 'Nhầm bên Phải/Trái: Mô tả ghi ở "Thận trái", Kết luận ghi "thận phải".',
      suggestion: 'Đổi thành "thận trái" và thêm dấu "#" trước số đo.',
      edit_action: 'replace',
      target_section: 'impression',
      replacement_text: 'Nang đơn thuần thận trái kích thước #18 mm'
    },
    {
      severity: 'medium',
      section: 'findings',
      exact_quote: 'trong lòng có sỏi tăng âm kích thước 11 mm',
      issue: 'Sót tổn thương ở Kết luận: đã mô tả sỏi túi mật kích thước #11 mm nhưng chưa đưa lên Kết luận.',
      suggestion: 'Bổ sung dòng sỏi túi mật kích thước #11 mm vào phần Kết luận.',
      edit_action: 'append',
      target_section: 'impression',
      replacement_text: '- Sỏi túi mật kích thước #11 mm.'
    }
  ],
  terminology_and_grading: [
    {
      severity: 'high',
      section: 'findings',
      exact_quote: 'khối giảm âm',
      issue: 'Sai thuật ngữ phương tiện: dùng "giảm âm" (siêu âm) trên phim CT.',
      suggestion: 'Sửa thành "khối giảm đậm độ".',
      edit_action: 'replace',
      target_section: 'findings',
      replacement_text: 'khối giảm đậm độ'
    },
    {
      severity: 'high',
      section: 'findings',
      exact_quote: 'sỏi tăng âm',
      issue: 'Sai thuật ngữ phương tiện: dùng "tăng âm" (siêu âm) trên phim CT.',
      suggestion: 'Sửa thành "sỏi tăng đậm độ".',
      edit_action: 'replace',
      target_section: 'findings',
      replacement_text: 'sỏi tăng đậm độ'
    },
    {
      severity: 'medium',
      section: 'findings',
      exact_quote: 'kích thước 34 x 28 mm',
      issue: 'Thiếu quy ước dấu "#" trước số đo kích thước.',
      suggestion: 'Thêm dấu "#" phía trước số đo (#34 x 28 mm).',
      edit_action: 'replace',
      target_section: 'findings',
      replacement_text: 'kích thước #34 x 28 mm'
    }
  ],
  missing_details: [],
  revised_report: {
    findings:
`- Gan: kích thước hơi lớn, bờ hơi không đều. Tại hạ phân thùy VI gan phải có khối giảm đậm độ, bờ khá rõ, kích thước #34 x 28 mm, ngấm thuốc mạnh ở thì động mạch.
- Đường mật trong gan không giãn. Túi mật thành không dày, trong lòng có sỏi tăng đậm độ kích thước #11 mm.
- Tụy, lách: kích thước bình thường, nhu mô đồng nhất.
- Thận trái: cực dưới có nang đơn thuần giảm đậm độ dịch đồng nhất, bờ đều, kích thước #18 mm, không có vách, không ngấm thuốc. Thận phải không thấy sỏi, không giãn đài bể thận.
- Ổ bụng: không thấy dịch tự do ổ bụng.`,
    impression:
`- Khối u hạ phân thùy VI gan phải kích thước #34 x 28 mm, theo dõi ung thư biểu mô tế bào gan (HCC).
- Sỏi túi mật kích thước #11 mm.
- Nang đơn thuần thận trái kích thước #18 mm.`
  }
};

export function getTemplateById(id) {
  return REPORT_TEMPLATES.find((t) => t.id === id) || REPORT_TEMPLATES[0];
}

export function buildDynamicChecklistPrompt(templateId, modality) {
  const tpl = getTemplateById(templateId);
  const activeModality = resolveModality(modality || tpl.modality);
  const profile = getModalityProfile(activeModality);

  if (tpl.modality === activeModality) {
    const gradings = tpl.gradingSystems.join(', ');
    const items = tpl.checklistItems.map((item, idx) => `${idx + 1}. ${item}`).join('\n');
    return [
      `MẪU CƠ QUAN & KỸ THUẬT ĐANG CHỌN: ${tpl.name} — Kỹ thuật: ${profile.fullLabel} (${profile.code})`,
      `BẢNG PHÂN ĐỘ ƯU TIÊN ÁP DỤNG (nếu đủ dữ liệu): ${gradings}`,
      `CHECKLIST CHUYÊN KHOA CẦN RÀ SOÁT:`,
      items
    ].join('\n');
  }

  // Trường hợp bác sĩ đổi Kỹ thuật chụp khác với mẫu cơ quan đang chọn (VD: chọn kỹ thuật MRI khi mẫu đang để CT Bụng)
  const gradings = profile.fallbackGradings.join(', ');
  const items = profile.fallbackChecklist.map((item, idx) => `${idx + 1}. ${item}`).join('\n');
  return [
    `KỸ THUẬT CHỤP ĐANG CHỌN (ƯU TIÊN TUYỆT ĐỐI): ${profile.fullLabel} (${profile.code})`,
    `LƯU Ý: Bác sĩ đã chọn kỹ thuật ${profile.fullLabel} (khác phương tiện của mẫu "${tpl.name}"), do đó BẮT BUỘC nhận xét, kiểm tra và dùng thuật ngữ hoàn toàn theo ${profile.fullLabel}.`,
    `BẢNG PHÂN ĐỘ THAM KHẢO THEO KỸ THUẬT (nếu đủ dữ liệu): ${gradings}`,
    `CHECKLIST RÀ SOÁT THEO KỸ THUẬT ${profile.code}:`,
    items
  ].join('\n');
}
