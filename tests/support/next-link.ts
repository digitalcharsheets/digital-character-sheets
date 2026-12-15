import { createElement, type ReactNode } from 'react';

/** Минимальный `next/link` для unit-тестов: настоящий `<a>` с href и rest. */
export interface LinkMockProps {
  href: string;
  children?: ReactNode;
  [key: string]: unknown;
}

export function LinkMock({ href, children, ...rest }: LinkMockProps) {
  return createElement('a', { href, ...rest }, children);
}
