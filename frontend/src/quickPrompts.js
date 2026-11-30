/**
 * Quick prompts shown under the chat input of an empty conversation. Each
 * entry is the message sent to /api/chat as-is; keep it in a form the backend
 * router already handles. Replace QUICK_PROMPTS with an API response later
 * without touching the UI. `icon` names a lucide icon mapped in the component.
 */
export const QUICK_PROMPTS = Object.freeze([
  {
    id: 'next-term',
    icon: 'list-checks',
    vi: 'Gợi ý các môn nên đăng ký cho kỳ tới',
    en: 'Suggest courses to register for next term',
  },
  {
    id: 'prerequisites',
    icon: 'shield-check',
    vi: 'Điều kiện học ET3300?',
    en: 'What are the requirements for ET3300?',
  },
  {
    id: 'credits-left',
    icon: 'graduation-cap',
    vi: 'Mình còn thiếu bao nhiêu tín chỉ để tốt nghiệp?',
    en: 'How many credits do I still need to graduate?',
  },
  {
    id: 'electives',
    icon: 'compass',
    vi: 'Tư vấn chọn môn tự chọn theo định hướng chuyên ngành',
    en: 'Help me pick electives for my specialization',
  },
]);

/**
 * @param {string} language 'vi' or 'en'
 * @returns {{ id: string, icon: string, text: string }[]}
 */
export function buildQuickPrompts(language) {
  const isVi = language === 'vi';
  return QUICK_PROMPTS.map(({ id, icon, vi, en }) => ({ id, icon, text: isVi ? vi : en }));
}
