/**
 * Gộp hai khối Lý luận chính trị và Toán & KHCB thành một dòng "Đại cương" khi
 * hiển thị. Đây chỉ là cách trình bày: mỗi khối con vẫn giữ nguyên số liệu và
 * dòng gộp chỉ hoàn thành khi cả hai khối con đều đủ (công thức tốt nghiệp xét
 * từng khối riêng).
 */
const GENERAL_EDUCATION_MATCHERS = [/lý luận chính trị/i, /toán\s*(và|&)\s*khoa học cơ bản/i];

const credits = (value) => Number(value) || 0;

/**
 * @param {object[]} groups graduation_group_audit từ backend
 * @param {string} label tên dòng gộp (theo ngôn ngữ giao diện)
 * @returns {object[]} danh sách để hiển thị; giữ nguyên nếu không tìm đủ hai khối
 */
export function withGeneralEducation(groups = [], label = 'Đại cương') {
  const indexes = GENERAL_EDUCATION_MATCHERS.map((pattern) =>
    groups.findIndex((group) => group.type !== 'ONE_OF_GROUPS' && pattern.test(String(group.name || ''))),
  );
  if (indexes.some((index) => index < 0) || indexes[0] === indexes[1]) return groups;

  const children = indexes.map((index) => groups[index]);
  const merged = {
    group_id: 'general-education',
    name: label,
    required_credits: children.reduce((sum, group) => sum + credits(group.required_credits), 0),
    // Tín chỉ dư ở một khối không bù cho khối kia.
    earned_credits: children.reduce(
      (sum, group) => sum + Math.min(credits(group.earned_credits), credits(group.required_credits)),
      0,
    ),
    is_complete: children.every((group) => group.is_complete),
    children,
  };

  const first = Math.min(...indexes);
  return groups.flatMap((group, index) => {
    if (index === first) return [merged];
    return indexes.includes(index) ? [] : [group];
  });
}
