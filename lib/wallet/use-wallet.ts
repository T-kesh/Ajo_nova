'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCircle, submitAction, waitForTransaction, type CircleState, type Submission } from './client';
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
  const [transactions, setTransactions] = useState<Submission[]>([]);
  const lock = useRef(false);
  const generation = useRef(0);
  const lastLedger = useRef(0);

  const refresh = useCallback(async () => {
    try { const result = await fetchCircle(); if (result.ledger >= lastLedger.current) { lastLedger.current = result.ledger; setCircle(result.circle); } }
    catch (error) { setError(message(error)); }
  }, []);

  useEffect(() => {
    if (!active) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 15000);
    return () => clearInterval(timer);
  }, [active, refresh]);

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
      if (lock.current) return;
      try { const current = await readVarial(await provider(), false); if (!stopped && generation.current === version) setAddress(current); }
      catch (error) { if (!stopped && generation.current === version) { setAddress(null); setError(message(error)); } }
    }, 3000);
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
    if (!address || lock.current || transactions.some(tx => tx.status === 'PENDING')) return;
    const source = address;
    lock.current = true; setBusy(true); setError('');
    try {
      const result = await submitAction(source, method, round,
        async xdr => signWithVarial(await provider(), xdr, source),
        hash => setTransactions(items => [{ hash, method, status: 'PENDING' }, ...items]));
      setTransactions(items => items.map(tx => tx.hash === result.hash ? result : tx));
      if (result.status === 'FAILED') setError('Stellar rejected or failed the transaction. No success was recorded.');
      if (result.status === 'NOT_SUBMITTED') setError('Stellar is busy and did not accept this transaction. Try again.');
      await refresh();
    } catch (error) { setError(message(error)); }
    finally { lock.current = false; setBusy(false); }
  };

  const recheck = async (transaction: Submission) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const result = await waitForTransaction(transaction.hash, transaction.method);
      setTransactions(items => items.map(tx => tx.hash === result.hash ? result : tx));
      await refresh();
    } catch (error) { setError(message(error)); }
    finally { lock.current = false; setBusy(false); }
  };

  return { address, busy, error, circle, transactions, connect, disconnect, act, recheck };
}

export type WalletSession = ReturnType<typeof useWallet>;
