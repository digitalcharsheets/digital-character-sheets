import { describe, expect, it } from 'vitest';

import { isCoreOnlyPath } from '@/lib/navigation/core-paths';

describe('публичная витрина `/showcase`', () => {
  it('использует ядро словаря без плагинов', () => {
    expect(isCoreOnlyPath('/showcase')).toBe(true);
    expect(isCoreOnlyPath('/showcase/')).toBe(true);
    expect(isCoreOnlyPath('/showcasex')).toBe(false);
  });
});
