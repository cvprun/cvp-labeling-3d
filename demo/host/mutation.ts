import {useMemo, useState} from 'react';

import type {HostMutateOptions, HostMutation} from '@cvprun/labeling-3d';

/**
 * 메모리에서 바로 끝나는 변경을 host 포트의 `HostMutation` 꼴로 감싼다. 기다릴 것이 없어 `isPending` 은 늘
 * 거짓이다. `fn` 이 던지면 `mutateAsync` 가 거절되고, `mutate` 는 `onError` 를 부른다(없으면 콘솔에 남긴다).
 */
export function useMemoryMutation<V, R>(fn: (vars: V) => R): HostMutation<V, R> {
  return useMemo(
    () => ({
      mutate(vars: V, options?: HostMutateOptions<R>) {
        let result: R;
        try {
          result = fn(vars);
        } catch (err) {
          if (options?.onError) options.onError(err);
          else console.error(err);
          return;
        }
        options?.onSuccess?.(result);
      },
      mutateAsync: async (vars: V) => fn(vars),
      isPending: false,
    }),
    [fn]
  );
}

/**
 * 시간이 걸리는 변경(옥트리 만들기)을 `HostMutation` 꼴로 감싼다. 도는 동안 `isPending` 이 참이다. `mutate` 의
 * 실패는 `onError` 로 가고, 없으면 콘솔에 남긴다.
 */
export function useAsyncMutation<V, R>(
  fn: (vars: V) => Promise<R>
): HostMutation<V, R> {
  const [pending, setPending] = useState(0);
  const run = useMemo(
    () => async (vars: V) => {
      setPending(n => n + 1);
      try {
        return await fn(vars);
      } finally {
        setPending(n => n - 1);
      }
    },
    [fn]
  );
  return useMemo(
    () => ({
      mutate(vars: V, options?: HostMutateOptions<R>) {
        run(vars).then(
          result => options?.onSuccess?.(result),
          (err: unknown) => {
            if (options?.onError) options.onError(err);
            else console.error(err);
          }
        );
      },
      mutateAsync: run,
      isPending: pending > 0,
    }),
    [run, pending]
  );
}
