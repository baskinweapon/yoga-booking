import type { AsanaDto, ClassDto } from '@yoga/shared';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type Tab = 'schedule' | 'asanas' | 'practice' | 'yogi' | 'studio';

export type Sheet =
  | { kind: 'asana'; asana: AsanaDto }
  | { kind: 'class-form'; classId?: number; initial?: ClassDto; day?: string }
  | { kind: 'attendees'; cls: ClassDto }
  | { kind: 'asana-form' }
  | { kind: 'teacher'; teacherId: number }
  | { kind: 'teacher-edit'; teacherId: number }
  | { kind: 'event'; cls: ClassDto };

interface Nav {
  tab: Tab;
  setTab: (t: Tab) => void;
  sheets: Sheet[];
  open: (s: Sheet) => void;
  /** Закрыть верхнюю шторку */
  back: () => void;
  closeAll: () => void;
}

const TABS: Tab[] = ['schedule', 'asanas', 'practice', 'yogi', 'studio'];

/** Вкладка из ссылки бота: ?tab=yogi (например, из сообщения о новом уровне) */
function initialTab(): Tab {
  const q = new URLSearchParams(location.search).get('tab') as Tab | null;
  return q && TABS.includes(q) ? q : 'schedule';
}

const NavContext = createContext<Nav | null>(null);

export function NavProvider({ children }: { children: ReactNode }) {
  const [tab, setTabState] = useState<Tab>(initialTab);
  const [sheets, setSheets] = useState<Sheet[]>([]);

  const open = useCallback((s: Sheet) => setSheets((st) => [...st, s]), []);
  const back = useCallback(() => setSheets((st) => st.slice(0, -1)), []);
  const closeAll = useCallback(() => setSheets([]), []);
  const setTab = useCallback((t: Tab) => {
    setSheets([]);
    setTabState(t);
  }, []);

  const value = useMemo(() => ({ tab, setTab, sheets, open, back, closeAll }), [tab, setTab, sheets, open, back, closeAll]);
  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

export function useNav(): Nav {
  const ctx = useContext(NavContext);
  if (!ctx) throw new Error('useNav outside NavProvider');
  return ctx;
}
