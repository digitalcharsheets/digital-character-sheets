'use client';

import { useCallback, useEffect, useState } from 'react';

import { clampCooldownSeconds } from '@/lib/settings/email-add-error';

/**
 * Один отсчёт на карточку почты: сервер держит общий лимит 60 секунд для
 * добавления адреса и повторной отправки письма, поэтому две независимые
 * кнопки не должны обходить его по очереди. `start` принимает значение из
 * `Retry-After` (после 429) или штатные 60 секунд (после успеха).
 */
export function useEmailCooldown() {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (seconds <= 0) return;
    const timer = window.setTimeout(() => {
      setSeconds((current) => Math.max(0, current - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [seconds]);

  const start = useCallback((value?: number) => {
    setSeconds(clampCooldownSeconds(value));
  }, []);

  return { seconds, active: seconds > 0, start };
}
