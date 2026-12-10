/**
 * App session: engine startup, the list of businesses, the business being worked on, the
 * app lock and shared constants. Business data itself is never cached here — screens ask the
 * engine, which is fast enough and always correct.
 */
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { databasePath, loadOrCreateKey } from '../database/keystore';
import type { Business, Constants } from '../models/types';
import { runAutoBackupIfDue } from '../services/autoBackup';
import { api, engineAvailable, EngineError } from '../services/engine';

type Phase =
  | { name: 'starting' }
  | { name: 'no_engine' }
  | { name: 'key_lost' }
  | { name: 'error'; message: string }
  | { name: 'ready' };

interface Session {
  phase: Phase;
  businesses: Business[];
  business: Business | null;
  /** { business_id } for engine calls; throws if no business is selected */
  biz: { business_id: string };
  constants: Constants | null;
  locked: boolean;
  pinSet: boolean;
  /** Bumped after every write so lists and the dashboard refresh. */
  version: number;
  touch: () => void;
  selectBusiness: (id: string) => Promise<void>;
  reload: () => Promise<void>;
  unlock: () => void;
  lockNow: () => void;
  setPinSet: (v: boolean) => void;
  restart: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);
const CURRENT_KEY = 'billing.current_business';
const LOCK_AFTER_MS = 60_000;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>({ name: 'starting' });
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [constants, setConstants] = useState<Constants | null>(null);
  const [locked, setLocked] = useState(false);
  const [pinSet, setPinSet] = useState(false);
  const [version, setVersion] = useState(0);
  const backgroundAt = useRef<number | null>(null);

  const reload = useCallback(async () => {
    const list = await api.business.list();
    setBusinesses(list);
    const saved = await SecureStore.getItemAsync(CURRENT_KEY);
    const pick = list.find((b) => b.id === saved) ?? list[0] ?? null;
    setCurrentId(pick?.id ?? null);
    setVersion((v) => v + 1);
  }, []);

  const start = useCallback(async () => {
    setPhase({ name: 'starting' });
    if (!engineAvailable()) {
      setPhase({ name: 'no_engine' });
      return;
    }
    try {
      const key = await loadOrCreateKey();
      if (key.status === 'lost') {
        setPhase({ name: 'key_lost' });
        return;
      }
      await api.open(databasePath(), key.key);
      const [consts, status] = await Promise.all([api.constants(), api.security.status()]);
      setConstants(consts);
      setPinSet(status.pin_set);
      setLocked(status.pin_set);
      await reload();
      setPhase({ name: 'ready' });
    } catch (e) {
      setPhase({ name: 'error', message: e instanceof EngineError ? e.message : String(e) });
    }
  }, [reload]);

  useEffect(() => {
    void start();
  }, [start]);

  // Lock again after the app has been in the background for a while.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') backgroundAt.current = Date.now();
      if (s === 'active' && backgroundAt.current && pinSet && Date.now() - backgroundAt.current > LOCK_AFTER_MS) {
        setLocked(true);
      }
    });
    return () => sub.remove();
  }, [pinSet]);

  // Automatic backup when one is due: once unlocked, and each time the app comes back.
  const ready = phase.name === 'ready' && !locked;
  useEffect(() => {
    if (!ready) return;
    void runAutoBackupIfDue();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void runAutoBackupIfDue();
    });
    return () => sub.remove();
  }, [ready]);

  const business = useMemo(() => businesses.find((b) => b.id === currentId) ?? null, [businesses, currentId]);

  const value: Session = {
    phase,
    businesses,
    business,
    get biz() {
      if (!currentId) throw new EngineError('validation', 'Create or choose a business first');
      return { business_id: currentId };
    },
    constants,
    locked,
    pinSet,
    version,
    touch: () => setVersion((v) => v + 1),
    selectBusiness: async (id: string) => {
      await SecureStore.setItemAsync(CURRENT_KEY, id);
      setCurrentId(id);
      setVersion((v) => v + 1);
    },
    reload,
    unlock: () => setLocked(false),
    lockNow: () => setLocked(pinSet),
    setPinSet,
    restart: start,
  };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
