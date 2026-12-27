// @vitest-environment jsdom
/// <reference lib="dom" />
import { beforeEach, describe, expect, test, vi } from 'vitest';

/**
 * A SESSION THE DATABASE ENDED SHOWS THE WARD THE SIGNED-OUT SCREEN (R-2026-09-30-221 GT; the
 * limits are migration 033). The ward console, rendered, with a token that needs renewing and a
 * server that refuses the renewal exactly as GoTrue refuses an ended session. That answer is
 * GoTrue's own, observed: tests/db/session_limits.test.ts reads the same status and error_code
 * from the running server.
 *
 * WHAT IS ASSERTED, on the load and on a publish: the screen's heading and its sentence are what
 * the ward reads; nothing but the renewal is sent, so no bed count goes out on an ended session;
 * and the form is gone. The control is the same page with a renewal that is only "not now": the
 * session is kept and the signed-out screen is NOT shown.
 *
 * NOT ASSERTED HERE, deliberately: that GoTrue answers this on hosted (the founder's step before
 * the plan changes), or how the screen looks (tests/compliance/ward_console_design.test.ts).
 *
 * GUARD CLASS: LIVE.
 */

const ENDED = { code: 400, error_code: 'session_expired', msg: 'Invalid Refresh Token: Session Expired' };
const TAP_AGAIN = 'Your session has ended. Tap the sign-in link on this handset again to sign back in.';
const ROW = { category: 'MATERNITY', offering: 'OFFERED', bed_count: 3, accepting: true, version: 4, gated_by: null, monitoring_state: 'ACTIVE', state: 'OK', source: 'WARD', can_publish: true };

const b64url = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
function fragment(secondsLeft: number): string {
  const now = Math.floor(Date.now() / 1000);
  const token = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
    sub: '11111111-1111-4111-8111-111111111111', session_id: '22222222-2222-4222-8222-222222222222',
    exp: now + secondsLeft, iat: now, role: 'authenticated', email: 'ward@example.invalid',
  })}.sig`;
  return `#access_token=${token}&refresh_token=r1&expires_at=${now + secondsLeft}&token_type=bearer`;
}
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Renders the console and returns the paths it sent, in order. */
async function open(secondsLeft: number, renewal: () => Response): Promise<string[]> {
  document.body.innerHTML = '<div id="app"></div>';
  window.history.replaceState(null, '', `/${fragment(secondsLeft)}`);
  const sent: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
    const path = new URL(String(url)).pathname;
    sent.push(path.split('/').at(-1) ?? '');
    if (path.endsWith('/token')) return renewal();
    return path.endsWith('/my_reporting_wards') ? json(200, [ROW]) : json(500, { message: 'unexpected call' });
  }));
  const { render } = await import('../../apps/ward-console/src/main.js');
  await render();
  return sent;
}
const text = (): string => document.body.textContent ?? '';
async function until(cond: () => boolean): Promise<void> {
  const stop = Date.now() + 5000;
  while (!cond()) {
    if (Date.now() > stop) throw new Error(`the page never reached the expected state. It reads: ${text().slice(0, 300)}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}
/** Every way the page is not the signed-out screen; empty means it is. */
function screenViolations(root: ParentNode): string[] {
  const out: string[] = [];
  if (root.querySelector('h1, h2')?.textContent !== 'Signed out') out.push('the heading is not "Signed out"');
  if (!(root.textContent ?? '').includes(TAP_AGAIN)) out.push('the sentence telling the ward what to do is missing');
  if (root.querySelector('form.publish') !== null) out.push('the publish form is still on the page');
  return out;
}

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('a session ended by the 24-hour or the 8-hour limit', () => {
  test('real console, opened again on an ended session, shows the signed-out screen and asks for nothing else', async () => {
    const sent = await open(5, () => json(400, ENDED));
    await until(() => text().includes('Signed out'));
    expect(screenViolations(document.body)).toEqual([]);
    expect(sent, 'something was sent on an ended session').toEqual(['token']);
  });

  test('real console, session ended while the form was open: the publish is NOT sent, and the ward is told', async () => {
    const clock = vi.spyOn(Date, 'now');
    const sent = await open(3600, () => json(400, ENDED));
    await until(() => document.querySelector('form.publish') !== null);
    const at = Date.now();
    clock.mockImplementation(() => at + 3_600_000);
    (document.querySelector('form.publish button[type="submit"]') as HTMLButtonElement).click();
    for (let i = 0; i < 400 && !text().includes('Signed out'); i += 1) await new Promise((r) => setTimeout(r, 5));
    expect(screenViolations(document.body)).toEqual([]);
    expect(sent, 'a bed count went out on an ended session').toEqual(['my_reporting_wards', 'token']);
  });

  test('control — a renewal that is only "not now" keeps the session and does not show the signed-out screen', async () => {
    await open(5, () => json(503, { message: 'busy' }));
    await until(() => text().includes('Try again'));
    expect(text()).not.toContain(TAP_AGAIN);
    expect(screenViolations(document.body)).toContain('the heading is not "Signed out"');
  });

  test('anti-vacuity — an empty page is not the signed-out screen', () => {
    expect(screenViolations(document.createElement('div'))).toEqual(['the heading is not "Signed out"', 'the sentence telling the ward what to do is missing']);
  });
});
