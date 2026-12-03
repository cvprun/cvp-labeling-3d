import {createContext, useContext} from 'react';

import type {Editor3DHost} from '@/host/host';

export const HostContext = createContext<Editor3DHost | null>(null);

/** host 포트. `EditorHostProvider` 밖에서 부르면 던진다. */
export function useHost(): Editor3DHost {
  const host = useContext(HostContext);
  if (!host) {
    throw new Error('3D 편집기는 EditorHostProvider 안에서 그린다.');
  }
  return host;
}
