import { createContext, useContext, useEffect, useRef } from 'react';

export type TownConfirmation = { label: string; detail: string; execute: () => void };
export type TownRefreshScope = 'facility' | 'detail';
export type TownRefresh = { reload: () => Promise<unknown>; loading: boolean; locked: boolean };

export const TownFacilityContext = createContext<{
  setRefresh: (scope: TownRefreshScope, refresh: TownRefresh | null) => void;
  confirm: (confirmation: TownConfirmation) => void;
} | null>(null);

export function useTownConfirmation() {
  return useContext(TownFacilityContext)?.confirm;
}

export function useTownFacilityRefresh(refresh: TownRefresh, scope: TownRefreshScope) {
  const setRefresh = useContext(TownFacilityContext)?.setRefresh;
  const reloadRef = useRef(refresh.reload);
  reloadRef.current = refresh.reload;
  const { loading, locked } = refresh;

  useEffect(() => {
    if (!setRefresh) return;
    setRefresh(scope, { reload: () => reloadRef.current(), loading, locked });
    return () => setRefresh(scope, null);
  }, [scope, loading, locked, setRefresh]);
}
