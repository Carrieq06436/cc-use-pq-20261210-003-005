import { mountGuide } from './guide-core.js';

const root = document.querySelector('#guide-root');
const params = new URL(location.href).searchParams;
void mountGuide(root, {
  number: params.get('number') ?? '',
  locale: params.get('locale') ?? 'zh',
  spa: false,
});
