import { expect, test } from '@playwright/test';

test('请求层保留三种请求头写法，并按正文类型发送', async ({ page }) => {
  await page.route('**/api/request-test', route => {
    const request = route.request();
    return route.fulfill({ json: {
      data: {
        marker: request.headers()['x-marker'],
        type: request.headers()['content-type'] ?? null,
        body: request.postData(),
      },
    } });
  });
  await page.goto('/login');
  const received = await page.evaluate(async () => {
    const { apiRequest } = await import('/src/utils/request.ts');
    const url = '/api/request-test';
    return [
      await apiRequest(url, { headers: { 'X-Marker': 'object' } }),
      await apiRequest(url, { method: 'POST', headers: new Headers({ 'X-Marker': 'instance' }), json: { ok: true } }),
      await apiRequest(url, { method: 'POST', headers: [['X-Marker', 'tuple'], ['content-type', 'application/custom']], json: null }),
      await apiRequest(url, { method: 'POST', body: '123' }),
    ].map(result => result.data);
  });
  expect(received).toEqual([
    { marker: 'object', type: null, body: null },
    { marker: 'instance', type: 'application/json', body: '{"ok":true}' },
    { marker: 'tuple', type: 'application/custom', body: 'null' },
    { type: 'text/plain;charset=UTF-8', body: '123' },
  ]);
});
