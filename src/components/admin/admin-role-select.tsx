'use client';

import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useTranslation } from '@/context/language-context';
import type { UserRole } from '@/lib/user-role';

/** Роль в админских диалогах: один список и одна подпись на create/edit. */
export function AdminRoleSelect({
  id,
  value,
  onChange,
  disabled,
}: {
  id: string;
  value: UserRole;
  onChange: (value: UserRole) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation();

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t('admin.columnRole')}</Label>
      <Select
        value={value}
        onValueChange={(next) => onChange(next as UserRole)}
        disabled={disabled}
      >
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="user">{t('admin.roleUser')}</SelectItem>
          <SelectItem value="tester">{t('admin.roleTester')}</SelectItem>
          <SelectItem value="admin">{t('admin.roleAdmin')}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}
