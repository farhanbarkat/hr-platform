import { useContext } from 'react';
import { RealtimeContext } from '../context/realtimeContext.js';

export function useRealtimeSocket() {
  return useContext(RealtimeContext);
}
