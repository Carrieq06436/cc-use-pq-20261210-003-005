// 窄屏触觉导览的精简入口是独立的 /guide.html（见 guide-entry.js 与 guide-core.js），
// 其路线可操作前的脚本与接口传输控制在 11 KiB 以内。
// 工作台内的 /?view=guide 地址统一规范化到该页面，避免把完整工作台外壳计入导览首包。
export async function render({ query }) {
  const params = new URLSearchParams();
  const number = query.get('number');
  const locale = query.get('locale');
  if (number) params.set('number', number);
  if (locale) params.set('locale', locale);
  const target = '/guide.html' + (params.size ? '?' + params.toString() : '');
  if (location.pathname !== '/guide.html') location.replace(target);
  return [];
}
