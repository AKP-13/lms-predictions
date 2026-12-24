// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { POST } from './route';

vi.mock('@/lib/auth', () => ({ auth: async () => null }));

afterEach(() => vi.unstubAllGlobals());

it('refuses a pick with no signed-in user, before it reads FPL', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);

  const response = await POST(
    new Request('http://localhost/api/predictions', {
      method: 'POST',
      body: JSON.stringify({
        team_selected: 'Arsenal',
        result_selected: 'Win',
        fpl_gw: 21
      })
    })
  );

  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({ reason: 'Sign in to make a pick.' });
  expect(fetchMock).not.toHaveBeenCalled();
});
