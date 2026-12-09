// src/components/parties/join-by-code-dialog.tsx
'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

import { Link2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useTranslation } from '@/context/language-context';
import { joinPath } from '@/lib/routes';

/**
 * Ввод кода приглашения. Мутации здесь нет: код уходит в адрес `/join/<code>`,
 * а членство создаёт только `POST /api/parties/join` на странице
 * подтверждения. Так ссылка «присоединиться» не может вступить в стол
 * побочным эффектом навигации.
 */
export function JoinByCodeDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [invalid, setInvalid] = useState(false);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setCode('');
      setInvalid(false);
    }
    onOpenChange(next);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = code.replace(/[^0-9A-Za-z]/g, '');
    if (normalized.length < 4) {
      setInvalid(true);
      return;
    }
    handleOpenChange(false);
    router.push(joinPath(normalized));
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-md"
        data-testid="join-by-code-dialog"
        aria-describedby="join-by-code-description"
      >
        <DialogHeader>
          <DialogTitle>{t('dashboard.joinTitle')}</DialogTitle>
          <DialogDescription id="join-by-code-description">
            {t('dashboard.joinDescription')}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="join-code-input">
              {t('dashboard.joinCodeLabel')}
            </Label>
            <Input
              id="join-code-input"
              data-testid="join-code-input"
              value={code}
              onChange={(event) => {
                setCode(event.target.value);
                setInvalid(false);
              }}
              placeholder={t('dashboard.joinCodePlaceholder')}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? 'join-code-error' : undefined}
            />
            {invalid && (
              <p
                id="join-code-error"
                className="text-destructive-soft-foreground text-sm"
              >
                {t('dashboard.joinInvalid')}
              </p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" data-testid="join-code-submit">
              <Link2 aria-hidden className="mr-2 h-4 w-4" />
              {t('dashboard.joinSubmit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
