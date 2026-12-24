import { createContext, useContext } from 'react';

export const AnalysisContext = createContext(null);

export function useSharedAnalysis() {
  return useContext(AnalysisContext);
}
