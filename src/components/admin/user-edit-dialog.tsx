'use client';

import { useEffect, useState } from 'react';

import { Loader2 } from 'lucide-react';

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
import { PasswordInput } from '@/components/ui/password-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslation } from '@/context/language-context';
import { useToast } from '@/hooks/use-toast';
import type { AdminUserSummary } from '@/lib/admin-types';
import { MIN_PASSWORD_LENGTH } from '@/lib/security/password-policy';
import type { UserRole } from '@/lib/user-role';

import { adminReasonMessage } from './admin-helpers';

interface UserEditDialogProps {
  user: AdminUserSummary | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (user: AdminUserSummary) => void;
}

/**
 * ─── LANDMARK: ADMIN_USER_EDIT ──────────────────────────────────────────────
 * Одна форма на все «поля пользователя»: отображаемое имя, логин, новый
 * пароль и роль. Пустой пароль означает «не менять» — он не отправляется.
 *
 * Инварианты (последний админ, запрет на себя) проверяет сервер: клиент лишь
 * показывает локализованную причину отказа.
 */
export function UserEditDialog({
  user,
  onOpenChange,
  onSaved,
}: UserEditDialogProps) {
  const { t, tUnsafe } = useTranslation();
  const { toast } = useToast();

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('user');
  const [isSaving, setIsSaving] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    setUsername(user.username);
    setPassword('');
    setRole(user.role);
    setError('');
    setIsSaving(false);
    setIsResending(false);
  }, [user]);

  const resendVerification = async () => {
    if (!user || isResending) return;
    setIsResending(true);
    try {
      const response = await fetch(
        `/api/admin/users/${user.uid}/email/resend`,
        { method: 'POST' },
      );
      toast({
        title: response.ok
          ? t('settings.emailSent')
          : t('settings.emailRequestFailed'),
      });
    } catch {
      toast({ title: t('settings.emailRequestFailed') });
    } finally {
      setIsResending(false);
    }
  };

  const handleOpenChange = (open: boolean) => {
    if (isSaving) return;
    onOpenChange(open);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user || isSaving) return;

    if (!displayName.trim()) {
      setError(t('admin.displayNameRequired'));
      return;
    }
    if (!username.trim()) {
      setError(t('admin.loginRequired'));
      return;
    }
    if (password && password.length < MIN_PASSWORD_LENGTH) {
      setError(t('admin.passwordShort'));
      return;
    }

    setError('');
    setIsSaving(true);

    try {
      const payload: Record<string, unknown> = {
        displayName: displayName.trim(),
        username: username.trim(),
        role,
      };
      if (password) payload.password = password;

      const res = await fetch(`/api/admin/users/${user.uid}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok || !data?.success || !data?.user) {
        setError(
          adminReasonMessage(data?.reason, tUnsafe) ||
            data?.error ||
            t('admin.saveFailed'),
        );
        return;
      }

      toast({ title: t('admin.userSaved') });
      onSaved(data.user as AdminUserSummary);
      onOpenChange(false);
    } catch {
      setError(t('admin.saveFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={!!user} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={!isSaving}
        data-testid="admin-edit-dialog"
      >
        <DialogHeader>
          <DialogTitle>{t('admin.editUser')}</DialogTitle>
          <DialogDescription>
            {t('admin.editUserDescription')}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="admin-edit-display-name">
              {t('common.displayName')}
            </Label>
            <Input
              id="admin-edit-display-name"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              disabled={isSaving}
              autoComplete="off"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="admin-edit-username">{t('auth.login')}</Label>
            <Input
              id="admin-edit-username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              disabled={isSaving}
              autoComplete="off"
            />
          </div>

          <div className="space-y-2">
            <Label>{t('settings.email')}</Label>
            {user?.contactEmail ? (
              <>
                <p className="font-mono text-sm break-all">
                  {user.contactEmail}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {user.contactEmailVerifiedAt ? (
                    <Badge variant="secondary">
                      {t('settings.emailVerified')}
                    </Badge>
                  ) : (
                    <Badge variant="outline">
                      {t('settings.emailUnverified')}
                    </Badge>
                  )}
                  {user.contactEmailStatus === 'bounced' && (
                    <Badge variant="destructive">
                      {t('settings.emailBounced')}
                    </Badge>
                  )}
                  {!user.contactEmailVerifiedAt && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={resendVerification}
                      disabled={isSaving || isResending}
                    >
                      {t('settings.resendEmail')}
                    </Button>
                  )}
                </div>
              </>
            ) : (
              <p className="text-muted-foreground text-sm">
                {t('settings.emailNoAddress')}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="admin-edit-password">
              {t('common.newPassword')}
            </Label>
            <PasswordInput
              id="admin-edit-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={isSaving}
              autoComplete="new-password"
            />
            <p className="text-muted-foreground text-xs">
              {t('admin.newPasswordHint')}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="admin-edit-role">{t('admin.columnRole')}</Label>
            <Select
              value={role}
              onValueChange={(value) => setRole(value as UserRole)}
              disabled={isSaving}
            >
              <SelectTrigger id="admin-edit-role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="user">{t('admin.roleUser')}</SelectItem>
                <SelectItem value="tester">{t('admin.roleTester')}</SelectItem>
                <SelectItem value="admin">{t('admin.roleAdmin')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {error && (
            <p
              className="text-destructive-soft-foreground text-sm"
              role="alert"
            >
              {error}
            </p>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isSaving}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={isSaving}>
              {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('admin.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
