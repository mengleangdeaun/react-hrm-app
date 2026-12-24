// Run: npm test. Plain Node: the native modules are stubbed, the queue logic is the real one.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { beforeEach, test } from 'node:test';

const g = (globalThis.__t = { store: new Map(), user: null, sent: [], reply: () => ({ data: {} }) });
const stubs = {
    '@react-native-async-storage/async-storage': `const s = globalThis.__t.store; export default {
        getItem: async (k) => s.get(k) ?? null, setItem: async (k, v) => void s.set(k, v), removeItem: async (k) => void s.delete(k) };`,
    'react-native': `export const AppState = { addEventListener() {} };`,
    react: `export const useEffect = 0, useState = 0, useCallback = 0;`,
    '@tanstack/react-query': `export const onlineManager = { isOnline: () => true, subscribe() {} };`,
    '../api/client': `export const AUTH_TOKEN_KEY = 'token', USER_DATA_KEY = 'user';
        export const apiClient = { request: async (r) => { globalThis.__t.sent.push(r); return globalThis.__t.reply(r); } };`,
    '../utils/storage': `export const storage = { getItem: async (k) => {
        const u = globalThis.__t.user; return u && (k === 'token' ? 'tok' : JSON.stringify({ id: u })); } };`,
    './queryPersister': `export const offlineQueryClient = { invalidateQueries() {} };`,
    './attachmentVault': `export const deleteVaultAttachments = async () => {};`,
};
registerHooks({
    resolve(specifier, context, next) {
        if (stubs[specifier] && !context.parentURL?.includes('node_modules')) {
            return { url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}`, shortCircuit: true };
        }
        try {
            return next(specifier, context);
        } catch (e) {
            return next(`${specifier}.ts`, context);
        }
    },
});

const { syncQueue, SYNC_QUEUE_STORAGE_KEY } = await import('./syncQueue.ts');
const { dropPastAttendance } = await import('../features/attendance/utils/optimisticAttendance.ts');

const failures = [];
syncQueue.subscribeFailures((op) => failures.push(op.failureReason));

const punch = (over = {}) => ({
    id: 'p1', userId: '1', type: 'attendance_punch', endpoint: '/clock-in', method: 'POST',
    payload: { branch_code: 'A' }, createdAt: new Date().toISOString(), retryCount: 0, idempotencyKey: 'k', ...over,
});
const seed = (...ops) => g.store.set(SYNC_QUEUE_STORAGE_KEY, JSON.stringify(ops));

beforeEach(() => {
    g.store.clear();
    g.user = '1';
    g.sent.length = failures.length = 0;
    g.reply = () => ({ data: {} });
});

test('a queued operation is never sent as another employee', async () => {
    seed(punch());
    g.user = '2';
    await syncQueue.processQueue();
    assert.equal(g.sent.length, 0);
    assert.equal((await syncQueue.getQueue()).length, 1);

    g.user = '1';
    await syncQueue.processQueue();
    assert.equal(g.sent.length, 1);
    assert.equal((await syncQueue.getQueue()).length, 0);
});

test('a punch the server refuses to save without a reason is resent with one', async () => {
    seed(punch());
    g.reply = (r) => ({ data: { require_reason: true, action: r.data.reason ? 'success' : 'warning' } });
    await syncQueue.processQueue();
    assert.equal(g.sent.length, 2);
    assert.match(g.sent[1].data.reason, /^Scanned offline at \d\d:\d\d/);
    assert.equal((await syncQueue.getQueue()).length, 0);
});

test("yesterday's punch is reported to the user, not filed under today", async () => {
    seed(punch({ createdAt: new Date(Date.now() - 864e5).toISOString() }));
    await syncQueue.processQueue();
    assert.equal(g.sent.length, 0);
    assert.deepEqual(failures, ['punch_sync_expired']);
    assert.equal((await syncQueue.getDeadLetters()).length, 1);
});

test('a punch survives a lost connection', async () => {
    seed(punch());
    g.reply = () => { throw new Error('Network Error'); };
    await syncQueue.processQueue();
    syncQueue.cancelRetry();
    assert.equal((await syncQueue.getQueue()).length, 1);
    assert.deepEqual(failures, []);
});

test("yesterday's cached punches do not count as today's", () => {
    const data = { dashboard: { clock_out_time: '17:00', today_shift: { shift: { start_time: '08:00' }, attendance_today: { out2: '17:00' } } } };
    assert.equal(dropPastAttendance(data, Date.now()), data);
    const { dashboard } = dropPastAttendance(data, Date.now() - 864e5);
    assert.equal(dashboard.clock_out_time, null);
    assert.equal(dashboard.today_shift.attendance_today, null);
    assert.equal(dashboard.today_shift.shift.start_time, '08:00');
});
