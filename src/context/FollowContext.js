import { createContext, useContext } from 'react';

/** The project's impact map, shared so it is only built once. */
export const TraceContext = createContext(null);
export const useSharedTrace = () => useContext(TraceContext);

/** The one column, env key or prompt that every suite highlights. */
export const FollowContext = createContext(null);
export const useFollow = () => useContext(FollowContext);
