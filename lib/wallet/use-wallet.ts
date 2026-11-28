'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiJson, fetchActivity, fetchCircle, fetchCircles, fetchToken, finaliseCreation, submitAction, submitCreation, type CircleForm, type CircleState, type Submission, type TokenInfo } from './client';
import { decodeHistory, historyKey, unresolved } from './history';
import { stellarConfig } from '../stellar/config';
import type { CircleRecord, IndexedEvent } from '../registry/store';
import { readVarial, signWithVarial } from './varial';
import { loadVarialProvider } from './provider';
import type { Method } from '../stellar/transaction';

const preference = 'ajonova.varial.connected';
const provider = loadVarialProvider;
const message = (error: unknown) => error instanceof Error ? error.message : 'Wallet request failed.';
function remember(connected: boolean) { try { if (connected) localStorage.setItem(preference, 'true'); else localStorage.removeItem(preference); } catch { /* Storage is optional. */ } }

export function useWallet(active: boolean) {
  const [address, setAddress] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [circle, setCircle] = useState<CircleState | null>(null);
  const [token, setToken] = useState<TokenInfo>({ code: 'USDC', decimals: 7 });
  const [transactions, setTransactions] = useState<Submission[]>([]);
  const [circles, setCircles] = useState<CircleRecord[]>([]);
  const [selected, setSelected] = useState<string>(stellarConfig.contractId);
  const [metadata, setMetadata] = useState<CircleRecord | null>(null);
  const [activity, setActivity] = useState<IndexedEvent[]>([]);
  const [freshAt, setFreshAt] = useState(0);
  const [readError, setReadError] = useState('');
  const [listError, setListError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'preparing' | 'signing' | 'confirming' | 'checking'>('idle');
  const refreshVersion = useRef(0);
  const history = useRef<Submission[]>([]);
  const selectedRef = useRef(selected);
  const updateHistory = useCallback((change: (items: Submission[]) => Submission[]) => {
    const next = change(history.current).slice(0, 100);
    // Persist before broadcasting, so a page close cannot silently lose a payment.
    try { localStorage.setItem(historyKey, JSON.stringify(next)); }
    catch { throw new Error('Browser storage is unavailable. Enable storage for this site before making payments, and check Activity for any transaction already submitted.'); }
    history.current = next; setTransactions(next);
  }, []);
  const selectCircle = useCallback((id: string) => {
    if (id === selectedRef.current) return;
    selectedRef.current = id; setSelected(id); setCircle(null); setMetadata(null); setActivity([]); lastLedger.current = 0; setFreshAt(0);
    const url = new URL(window.location.href); url.searchParams.set('circle', id);
    if (url.href !== window.location.href) window.history.pushState(null, '', url);
  }, []);
  const lock = useRef(false);
  const generation = useRef(0);
  const lastLedger = useRef(0);

  const refresh = useCallback(async () => {
    const id = selectedRef.current;
    const version = ++refreshVersion.current;
    const current = () => version === refreshVersion.current && id === selectedRef.current;
    setRefreshing(true);
    await Promise.allSettled([
      fetchCircle(id).then(result => {
        if (current() && result.ledger >= lastLedger.current) { lastLedger.current = result.ledger; setCircle(result.circle); setMetadata(result.metadata); setFreshAt(Date.now()); setReadError(''); }
      }).catch(error => { if (current()) setReadError(message(error)); }),
      fetchCircles().then(list => { if (current()) { setCircles(list); setListError(''); } }).catch(error => { if (current()) setListError(message(error)); }),
      fetchActivity(id).then(events => { if (current()) setActivity(events); }).catch(() => { /* Activity failure must not block payments or the circle list. */ }),
    ]);
    if (current()) setRefreshing(false);
  }, []);

  useEffect(() => {
    if (!active) return;
    void refresh();
    const tick = () => { if (document.visibilityState === 'visible') void refresh(); };
    const timer = setInterval(tick, 15000);
    // Refresh as soon as the tab is visible again instead of waiting for the interval.
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [active, refresh, selected]);

  useEffect(() => {
    try { const values = decodeHistory(localStorage.getItem(historyKey)); history.current = values; setTransactions(values); } catch { /* Signing will fail safely if persistence is unavailable. */ }
    const restoreSelection = () => {
      const id = new URL(window.location.href).searchParams.get('circle');
      if (!id) selectCircle(stellarConfig.contractId);
      else if (/^C[A-Z2-7]{55}$/.test(id)) selectCircle(id);
      else setError('The invitation link contains an invalid circle address. Ask the sender to copy the link again.');
    };
    restoreSelection();
    const sync = (event: StorageEvent) => { if (event.key === historyKey) { const values = decodeHistory(event.newValue); history.current = values; setTransactions(values); } };
    window.addEventListener('storage', sync); window.addEventListener('popstate', restoreSelection);
    return () => { window.removeEventListener('storage', sync); window.removeEventListener('popstate', restoreSelection); };
  }, [selectCircle]);

  // Token metadata drives display formatting; the contract is the source of truth for amounts.
  useEffect(() => {
    if (!active) return;
    let mounted = true;
    void fetchToken().then(value => { if (mounted) setToken(value); }).catch(() => { /* Keep the deployment defaults. */ });
    return () => { mounted = false; };
  }, [active]);

  useEffect(() => {
    let mounted = true;
    const version = generation.current;
    try { if (localStorage.getItem(preference) === 'true') {
      void provider().then(p => readVarial(p, false)).then(value => { if (mounted && generation.current === version) setAddress(value); }).catch(e => { if (mounted && generation.current === version) setError(message(e)); });
    } } catch { /* Storage is optional. */ }
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!address || !active) return;
    let stopped = false;
    const version = generation.current;
    const timer = setInterval(async () => {
      // Extension calls are relatively expensive; do not probe a hidden tab.
      if (lock.current || document.visibilityState !== 'visible') return;
      try { const current = await readVarial(await provider(), false); if (!stopped && generation.current === version) setAddress(current); }
      catch (error) { if (!stopped && generation.current === version) { setAddress(null); setError(message(error)); } }
    }, 5000);
    return () => { stopped = true; clearInterval(timer); };
  }, [address, active]);

  const connect = async () => {
    if (lock.current) return;
    generation.current += 1;
    lock.current = true; setBusy(true); setError('');
    try { const value = await readVarial(await provider(), true); setAddress(value); remember(true); return value; }
    catch (error) { setError(message(error)); return null; }
    finally { lock.current = false; setBusy(false); }
  };

  const disconnect = () => {
    if (lock.current) return;
    generation.current += 1; remember(false); setAddress(null); setError('');
  };

  const act = async (method: Method, round?: number) => {
    if (!address || lock.current) return;
    if (history.current.some(tx => tx.source === address && unresolved(tx))) { setError('A previous transaction needs confirmation. Open Activity and check its status before starting another.'); return; }
    const source = address;
    lock.current = true; setBusy(true); setError(''); setPhase('preparing');
    try {
      const result = await submitAction(source, method, round,
        async xdr => { setPhase('signing'); return signWithVarial(await provider(), xdr, source); },
        (hash, context) => { updateHistory(items => [{ hash, method, status: 'PENDING', ...context }, ...items]); setPhase('confirming'); }, selectedRef.current);
      updateHistory(items => items.map(tx => tx.hash === result.hash ? result : tx));
      if (result.status === 'FAILED') setError('Stellar rejected or failed the transaction. No success was recorded.');
      if (result.status === 'NOT_SUBMITTED') setError('Stellar is busy and did not accept this transaction. Try again.');
      await refresh();
    } catch (error) { setError(message(error)); }
    finally { lock.current = false; setBusy(false); setPhase('idle'); }
  };

  const recheck = useCallback(async (transaction: Submission) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(''); setPhase('checking');
    try {
      const status = await apiJson<{ status: Submission['status'] }>('/api/transactions/reconcile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(transaction) });
      const result = { ...transaction, status: status.status };
      if (result.status === 'SUCCESS' && result.intentId) {
        try { await finaliseCreation(result); result.registrationPending = false; } catch { result.registrationPending = true; }
      }
      updateHistory(items => items.map(tx => tx.hash === result.hash ? result : tx));
      await refresh();
    } catch (error) { setError(message(error)); }
    finally { lock.current = false; setBusy(false); setPhase('idle'); }
  }, [refresh, updateHistory]);

  useEffect(() => {
    if (!active || !address) return;
    const timer = setInterval(() => { const tx = history.current.find(tx => tx.source === address && unresolved(tx)); if (tx && !lock.current) void recheck(tx); }, 15000);
    return () => clearInterval(timer);
  }, [active, address, recheck]);

  const create = async (form: Omit<CircleForm, 'source'>) => {
    if (!address || lock.current) return false;
    if (history.current.some(tx => tx.source === address && unresolved(tx))) { setError('A previous transaction needs confirmation. Open Activity and check its status before creating another circle.'); return false; }
    const source = address;
    lock.current = true; setBusy(true); setError(''); setPhase('preparing');
    try {
      const result = await submitCreation({ ...form, source }, async xdr => { setPhase('signing'); return signWithVarial(await provider(), xdr, source); },
        (hash, context) => { updateHistory(items => [{ hash, method: 'create', status: 'PENDING', ...context }, ...items]); setPhase('confirming'); });
      updateHistory(items => items.map(tx => tx.hash === result.hash ? result : tx));
      if (result.status === 'SUCCESS' && !result.registrationPending && result.contractId) { selectCircle(result.contractId); await refresh(); return true; }
      setError(result.status === 'FAILED' ? 'Deployment failed. Check your XLM balance and retry.' : 'Deployment is awaiting confirmation. Its receipt is saved under Activity.');
    } catch (error) { setError(message(error)); }
    finally { lock.current = false; setBusy(false); setPhase('idle'); }
    return false;
  };

  const pending = transactions.some(tx => tx.source === address && unresolved(tx));
  return { address, busy, error, circle, token, transactions, connect, disconnect, act, recheck, create, circles, selected, selectCircle, metadata, activity, freshAt, refresh, refreshing, readError, listError, pending, phase };
}

export type WalletSession = ReturnType<typeof useWallet>;
