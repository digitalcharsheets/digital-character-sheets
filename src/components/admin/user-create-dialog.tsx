'use client';

import { useEffect, useRef, useState } from 'react';

import { Check, Copy, RefreshCw, UserPlus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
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
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/context/language-context';
import { useSudo } from '@/context/sudo-context';
import { useToast } from '@/hooks/use-toast';
import type { AdminUserSummary } from '@/lib/admin-types';
import { copyTextToClipboard } from '@/lib/clipboard';
import {
  generateAdminPassword,
  generateAdminRecoveryPhrase,
} from '@/lib/security/generate-secrets';
import { passwordPolicyError } from '@/lib/security/password-policy';
import { phrasePolicyError } from '@/lib/security/phrase-policy';
import type { UserRole } from '@/lib/user-role';

import { AdminCredentialsFields } from './admin-credentials-fields';
import { AdminDialogActions } from './admin-dialog-actions';
import { adminReasonMessage } from './admin-helpers';
import { AdminRoleSelect } from './admin-role-select';

interface UserCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (user: AdminUserSummary) => void;
}

/**
 * ─── LANDMARK: ADMIN_USER_CREATE ───────────────────────────────────────────
 * Создание аккаунта администратором: роль, временный пароль и кодовая фраза.
 * Пароль и фраза генерируются CSPRNG на клиенте, но сервер повторно
 * проверяет политику и занятость логина/email (включая резервы корзины).
 *
 * После успеха форма сменяется экраном «Данные для входа»: значения
 * показываются один раз, их можно скопировать. Закрытие окна необратимо
 * теряет фразу — на сервере остаётся только scrypt-хэш.
 */
export function UserCreateDialog({
  open,
  onOpenChange,
  onCreated,
}: UserCreateDialogProps) {
  const { t, tUnsafe } = useTranslation();
  const { toast } = useToast();
  const { sudoFetch } = useSudo();

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<UserRole>('user');
  const [password, setPassword] = useState('');
  const [phrase, setPhrase] = useState('');
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [created, setCreated] = useState<AdminUserSummary | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState<'password' | 'phrase' | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const phraseRef = useRef<HTMLTextAreaElement>(null);
  const phraseFieldRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    setDisplayName('');
    setUsername('');
    setRole('user');
    setPassword(generateAdminPassword());
    setPhrase(generateAdminRecoveryPhrase());
    setMustChangePassword(true);
    setCreated(null);
    setError('');
    setIsSaving(false);
    setCopied(null);
  }, [open]);

  const handleOpenChange = (next: boolean) => {
    if (isSaving) return;
    onOpenChange(next);
  };

  const copy = async (
    value: string,
    kind: 'password' | 'phrase',
    fallback: HTMLInputElement | HTMLTextAreaElement | null,
  ) => {
    if (await copyTextToClipboard(value)) {
      setCopied(kind);
      return;
    }
    // Буфер обмена недоступен даже через fallback: значение остаётся в поле,
    // выделяем его для ручного копирования.
    fallback?.focus();
    fallback?.select();
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSaving) return;

    if (!displayName.trim()) {
      setError(t('admin.displayNameRequired'));
      return;
    }
    if (!username.trim()) {
      setError(t('admin.loginRequired'));
      return;
    }
    const passwordError = passwordPolicyError(password);
    if (passwordError) {
      setError(t('admin.passwordShort'));
      return;
    }
    const phraseError = phrasePolicyError(phrase);
    if (phraseError) {
      setError(t('admin.phraseInvalid'));
      return;
    }

    setError('');
    setIsSaving(true);
    try {
      const response = await sudoFetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: displayName.trim(),
          username: username.trim(),
          role,
          password,
          recoveryPhrase: phrase,
          mustChangePassword,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success || !data?.user) {
        setError(
          adminReasonMessage(data?.reason, tUnsafe) ||
            data?.error ||
            t('admin.createUserFailed'),
        );
        return;
      }
      setCreated(data.user as AdminUserSummary);
      // Экран «Данные для входа» показывает свои кнопки копирования: след
      // «Скопировано» из формы не должен переехать на них.
      setCopied(null);
      toast({ title: t('admin.createUserSuccess') });
      onCreated(data.user as AdminUserSummary);
    } catch {
      setError(t('admin.createUserFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  const roleBadge = created ? (
    <Badge variant={created.role === 'admin' ? 'default' : 'secondary'}>
      {created.role === 'admin'
        ? t('admin.roleAdmin')
        : created.role === 'tester'
          ? t('admin.roleTester')
          : t('admin.roleUser')}
    </Badge>
  ) : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-lg"
        showCloseButton={!isSaving}
        data-testid="admin-create-dialog"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center justify-center gap-2 sm:justify-start">
            <UserPlus className="h-5 w-5" aria-hidden="true" />
            {created ? t('admin.credentialsTitle') : t('admin.createUserTitle')}
          </DialogTitle>
          <DialogDescription>
            {created
              ? t('admin.credentialsWarning')
              : t('admin.createUserDescription')}
          </DialogDescription>
        </DialogHeader>

        {created ? (
          <div className="space-y-4">
            <div className="rounded-md border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{created.displayName}</span>
                {roleBadge}
              </div>
              <p className="text-muted-foreground mt-1 font-mono text-xs">
                @{created.username}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="admin-created-password">
                {t('common.newPassword')}
              </Label>
              <div className="flex gap-2">
                <Input
                  ref={passwordRef}
                  id="admin-created-password"
                  value={password}
                  readOnly
                  className="font-mono"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={() =>
                    void copy(password, 'password', passwordRef.current)
                  }
                  aria-label={t('admin.copy')}
                  title={t('admin.copy')}
                >
                  {copied === 'password' ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="admin-created-phrase">
                {t('auth.recoveryPhraseLabel')}
              </Label>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <Textarea
                    ref={phraseRef}
                    id="admin-created-phrase"
                    value={phrase}
                    readOnly
                    rows={3}
                    className="font-mono"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="shrink-0"
                  onClick={() => void copy(phrase, 'phrase', phraseRef.current)}
                  aria-label={t('admin.copy')}
                  title={t('admin.copy')}
                >
                  {copied === 'phrase' ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" onClick={() => handleOpenChange(false)}>
                {t('admin.done')}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="admin-create-display-name">
                {t('common.displayName')}
              </Label>
              <Input
                id="admin-create-display-name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                disabled={isSaving}
                autoComplete="off"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="admin-create-username">{t('auth.login')}</Label>
              <Input
                id="admin-create-username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                disabled={isSaving}
                autoComplete="off"
              />
            </div>

            <AdminRoleSelect
              id="admin-create-role"
              value={role}
              onChange={setRole}
              disabled={isSaving}
            />

            <AdminCredentialsFields
              idPrefix="admin-create"
              password={password}
              onPasswordChange={setPassword}
              mustChangePassword={mustChangePassword}
              onMustChangePasswordChange={setMustChangePassword}
              disabled={isSaving}
              passwordHint={t('admin.createPasswordHint')}
            />

            <div className="space-y-2">
              <Label htmlFor="admin-create-phrase">
                {t('auth.recoveryPhraseLabel')}
              </Label>
              {/*
                Фраза восстановления показывается один раз, поэтому поле
                переносимое: целиком видно на телефоне и в десктопном диалоге.
                Кнопка копирования — рядом с генератором, как у пароля на
                экране «Данные для входа».
              */}
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <Textarea
                    ref={phraseFieldRef}
                    id="admin-create-phrase"
                    value={phrase}
                    onChange={(event) => {
                      setPhrase(event.target.value);
                      setCopied(null);
                    }}
                    disabled={isSaving}
                    autoComplete="off"
                    rows={3}
                    className="font-mono"
                  />
                </div>
                <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() =>
                      void copy(phrase, 'phrase', phraseFieldRef.current)
                    }
                    disabled={isSaving}
                    aria-label={t('admin.copy')}
                    title={t('admin.copy')}
                  >
                    {copied === 'phrase' ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => {
                      setPhrase(generateAdminRecoveryPhrase());
                      setCopied(null);
                    }}
                    disabled={isSaving}
                    aria-label={t('admin.generatePhrase')}
                    title={t('admin.generatePhrase')}
                  >
                    <RefreshCw className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <p className="text-muted-foreground text-xs">
                {t('auth.recoveryPhraseHint')}
              </p>
            </div>

            {error && (
              <p
                className="text-destructive-soft-foreground text-sm"
                role="alert"
              >
                {error}
              </p>
            )}

            <AdminDialogActions
              busy={isSaving}
              submitLabel={t('admin.createUser')}
              onCancel={() => handleOpenChange(false)}
            />
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
