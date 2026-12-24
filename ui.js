import { paths } from './icons.js?v=3.4.0';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);

export function icon(name, size = 20) {
  const drawing = paths[name] || paths.circle;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+Number(size)+'" height="'+Number(size)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+drawing+'</svg>';
}
