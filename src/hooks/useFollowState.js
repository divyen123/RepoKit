import { useEffect, useMemo } from 'react';
import { followResult, makePin, pinKey, pinRelation } from '../core/pin.js';

/** What is pinned, and what the open project says about it. */
export function useFollowState({ pin, isReady, trace, dispatch }) {
  const { trace: ask, pin: answer, scan } = trace;
  useEffect(() => {
    if (pin && isReady) ask('pin', pin);
  }, [pin, isReady, ask]);

  // An answer to an earlier pin says nothing about this one.
  const result = answer?.target === pin ? answer?.result : null;
  return useMemo(() => {
    const { files, related, list } = followResult(result);
    return {
      pin,
      files,
      related: list,
      isMissing: Boolean(result?.missing),
      isReading: Boolean(pin && isReady && !result && !scan?.error),
      relation: (target) => pinRelation(pin, related, target),
      toggle: (target) => dispatch({ type: 'SET_PIN', pin: pinKey(target) === pinKey(pin) ? null : makePin(target) }),
      stop: () => dispatch({ type: 'SET_PIN', pin: null }),
    };
  }, [pin, result, isReady, scan?.error, dispatch]);
}
