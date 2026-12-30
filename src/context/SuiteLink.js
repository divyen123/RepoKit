import { createContext, useContext } from 'react';

// Reuse App's navigation so a local selection can follow a link without going into the URL.
export const SuiteLink = createContext(null);
export const useOpenSuite = () => useContext(SuiteLink);
