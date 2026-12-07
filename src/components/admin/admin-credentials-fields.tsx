'use client';

import { RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { useTranslation } from '@/context/language-context';
import { generateAdminPassword } from '@/lib/security/generate-secrets';

/**
 * Общие поля временного пароля и требования его сменить. Один компонент на
 * создание и редактирование, чтобы генератор и подсказка не разъезжались.
 */
export function AdminCredentialsFields({
  idPrefix,
  password,
  onPasswordChange,
  mustChangePassword,
  onMustChangePasswordChange,
  disabled,
  passwordHint,
}: {
  idPrefix: string;
  password: string;
  onPasswordChange: (value: string) => void;
  mustChangePassword: boolean;
  onMustChangePasswordChange: (value: boolean) => void;
  disabled: boolean;
  passwordHint?: string;
}) {
  const { t } = useTranslation();

  return (
    <>
      <div className="space-y-2">
        <Label htmlFor={`${idPrefix}-password`}>
          {t('common.newPassword')}
        </Label>
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <PasswordInput
              id={`${idPrefix}-password`}
              value={password}
              onChange={(event) => onPasswordChange(event.target.value)}
              disabled={disabled}
              autoComplete="new-password"
              className="font-mono"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => {
              onPasswordChange(generateAdminPassword());
              onMustChangePasswordChange(true);
            }}
            disabled={disabled}
            aria-label={t('admin.generatePassword')}
            title={t('admin.generatePassword')}
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
        <p className="text-muted-foreground text-xs">
          {passwordHint ?? t('admin.newPasswordHint')}
        </p>
      </div>

      <label className="flex items-start gap-2 text-sm">
        <Checkbox
          checked={mustChangePassword}
          onCheckedChange={(value) =>
            onMustChangePasswordChange(value === true)
          }
          disabled={disabled}
        />
        <span>{t('admin.mustChangePasswordLabel')}</span>
      </label>
    </>
  );
}
