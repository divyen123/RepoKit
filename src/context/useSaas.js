import { createContext, useContext } from 'react';

export const SaasContext = createContext(null);

export function useSaas() {
  const ctx = useContext(SaasContext);
  if (!ctx) {
    throw new Error('useSaas must be used inside SaasProvider');
  }
  return ctx;
}
