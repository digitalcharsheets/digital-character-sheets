'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import { AlertTriangle, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
import { PasswordInput } from '@/components/ui/password-input';
import { useTranslation } from '@/context/language-context';
import { useLocalAuth } from '@/context/local-auth-context';

/**
 * ─── LANDMARK: DELETE ACCOUNT CARD ──────────────────────────────────────────
 * «Опасная зона» на /settings. Удаление аккаунта требует:
 *   • явного открытия диалога (кнопка не удаляет сразу);
 *   • прочтения предупреждения о необратимости (оно в самом диалоге);
 *   • текущего пароля — повторная аутентификация, одной сессии мало.
 *
 * Пока идёт запрос, диалог нельзя закрыть, а кнопка подтверждения показывает
 * «Удаление...»: иначе повторный клик отправил бы второй DELETE.
 */
export function DeleteAccountCard() {
  const { user, deleteAccount } = useLocalAuth();
  const { t } = useTranslation();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState('');

  const passwordRef = useRef<HTMLInputElement>(null);

  if (!user) return null;

  const handleOpenChange = (next: boolean) => {
    // Во время удаления диалог не закрываем: запрос уже ушёл.
    if (isDeleting) return;
    setOpen(next);
    if (!next) {
      setPassword('');
      setCode('');
      setError('');
    }
  };

  const mapDeleteError = (reason?: string, message?: string) => {
    if (reason === 'invalid_password') {
      return t('settings.deleteAccountIncorrectPassword');
    }
    if (reason === 'invalid_input') {
      return t('settings.deleteAccountPasswordRequired');
    }
    if (reason === 'totp_invalid') {
      return t('settings.twoFactorInvalid');
    }
    if (reason === 'totp_unavailable') {
      return t('settings.twoFactorUnavailable');
    }
    return message || t('settings.deleteAccountFailed');
  };

  const handleDelete = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || isDeleting) return;

    if (!password.trim()) {
      setError(t('settings.deleteAccountPasswordRequired'));
      return;
    }
    if (user.totpEnabled && !code.trim()) {
      setError(t('settings.twoFactorRequired'));
      return;
    }

    setError('');
    setIsDeleting(true);

    const result = await deleteAccount(password, code);

    if (result.success) {
      // Аккаунта больше нет: сервер уже стёр cookie, контекст — localStorage.
      setOpen(false);
      router.replace('/login');
      return;
    }

    setIsDeleting(false);
    setError(mapDeleteError(result.reason, result.error));
  };

  return (
    <>
      <Card className="border-destructive/60" data-testid="danger-zone-card">
        <CardHeader>
          <CardTitle className="text-destructive-soft-foreground flex items-center gap-2">
            <AlertTriangle className="h-5 w-5" />
            {t('settings.dangerZone')}
          </CardTitle>
          <CardDescription>
            {t('settings.dangerZoneDescription')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground mb-3 text-sm">
            {t('settings.deleteAccountDescription')}
          </p>
          <Button
            type="button"
            variant="destructive"
            onClick={() => setOpen(true)}
            data-testid="delete-account-open"
            className="w-full"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            {t('settings.deleteAccount')}
          </Button>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          showCloseButton={!isDeleting}
          data-testid="delete-account-dialog"
          onOpenAutoFocus={(event) => {
            // Открываем диалог сразу на поле пароля, а не на крестике.
            event.preventDefault();
            passwordRef.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('settings.deleteAccountConfirmTitle')}</DialogTitle>
            <DialogDescription>
              {t('settings.deleteAccountIrreversible')}
            </DialogDescription>
          </DialogHeader>

          <div className="border-destructive/25 bg-destructive-soft text-destructive-soft-foreground flex gap-3 rounded-md border p-3 text-sm">
            <AlertTriangle className="text-destructive-soft-foreground mt-0.5 h-4 w-4 shrink-0" />
            <p>{t('settings.deleteAccountWarning')}</p>
          </div>

          <form onSubmit={handleDelete} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="delete-account-password">
                {t('settings.deleteAccountPasswordLabel')}
              </Label>
              <PasswordInput
                ref={passwordRef}
                id="delete-account-password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={t('settings.deleteAccountPasswordPlaceholder')}
                disabled={isDeleting}
              />
              <p className="text-muted-foreground text-xs">
                {t('settings.deleteAccountPasswordHint')}
              </p>
            </div>

            {user.totpEnabled && (
              <div className="space-y-2">
                <Label htmlFor="delete-account-code">
                  {t('settings.secondFactorCodeLabel')}
                </Label>
                <Input
                  id="delete-account-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder={t('settings.secondFactorCodePlaceholder')}
                  disabled={isDeleting}
                />
                <p className="text-muted-foreground text-xs">
                  {t('settings.deleteAccountTotpHint')}
                </p>
              </div>
            )}

            {error && (
              <p
                role="alert"
                data-testid="delete-account-error"
                className="text-destructive-soft-foreground text-sm font-medium"
              >
                {error}
              </p>
            )}

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={isDeleting}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={
                  !password.trim() ||
                  (user.totpEnabled && !code.trim()) ||
                  isDeleting
                }
                data-testid="delete-account-confirm"
              >
                {isDeleting
                  ? t('settings.deleteAccountDeleting')
                  : t('settings.deleteAccountConfirmAction')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
