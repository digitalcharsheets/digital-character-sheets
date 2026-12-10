'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type FieldErrors, type Resolver } from 'react-hook-form';
import { z } from 'zod';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  useCharacterContext,
  useToast,
  useTranslation,
} from '@/games/plugin-host';
import type { CreateFormProps } from '@/games/types';
import {
  buildInvalidFormAlert,
  focusFirstInvalidField,
} from '@/lib/form-validation';

import { FIELD_LIMITS } from '../shared/limits';
import { createSandboxDefaults } from './defaults';
import { totalScore } from './rules';

/**
 * ─── PATTERN: CREATE FORM (P08) ───────────────────────────────────────────
 * Форма создания по контракту SDK: zod-схема с границами из `FIELD_LIMITS`,
 * RHF, `noValidate` и тост с фокусом на первой ошибке. Иначе браузер
 * блокирует submit своим `min`/`max`, и игрок видит «немую» кнопку без
 * локализованного сообщения.
 *
 * Живые связи: итог пересчитывается из характеристик до создания листа, а
 * `createSandboxDefaults` собирает тот же черновик, что и импорт, — второй
 * фабрики персонажа в плагине нет.
 */
type FormValues = {
  name: string;
  origin: string;
  role: string;
  might: number;
  wits: number;
};

export function SandboxCharacterForm({
  onCreated,
  onCancel,
}: CreateFormProps = {}) {
  const { addCharacter } = useCharacterContext();
  const { toast } = useToast();
  const { t } = useTranslation();

  // Схема собирается внутри компонента: сообщения обязаны быть на языке
  // интерфейса, а не строками zod по умолчанию.
  const formSchema = z.object({
    name: z
      .string()
      .min(2, t('common.nameMinLength'))
      .max(FIELD_LIMITS.name, t('common.fieldTooLong')),
    origin: z.string().max(FIELD_LIMITS.short),
    role: z.string().max(FIELD_LIMITS.short),
    might: z.coerce.number().int().min(1).max(99),
    wits: z.coerce.number().int().min(1).max(99),
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema) as unknown as Resolver<FormValues>,
    shouldFocusError: false,
    defaultValues: {
      name: '',
      origin: '',
      role: '',
      might: 10,
      wits: 10,
    },
  });

  const might = Number(form.watch('might')) || 0;
  const wits = Number(form.watch('wits')) || 0;
  const total = totalScore(might, wits, 0);

  const handleInvalid = (errors: FieldErrors<FormValues>) => {
    window.setTimeout(focusFirstInvalidField, 0);
    const alert = buildInvalidFormAlert(errors, {
      title: t('common.fillRequiredFields'),
      fallback: t('common.checkFields'),
    });
    toast({
      variant: 'destructive',
      title: alert.title,
      description: alert.description,
    });
  };

  async function onSubmit(values: FormValues) {
    const draft = createSandboxDefaults({
      name: values.name,
      origin: values.origin,
      role: values.role,
    });
    const stats = { might: values.might, wits: values.wits };
    const created = await addCharacter({
      ...draft,
      stats,
      total: totalScore(stats.might, stats.wits, draft.manualTotal),
    } as unknown as Parameters<typeof addCharacter>[0]);

    if (created) {
      toast({
        title: t('common.characterCreatedTitle'),
        description: t('sandbox.created'),
      });
      onCreated?.(created.id, { openNotes: true });
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('sandbox.sheetTitle')}</CardTitle>
      </CardHeader>
      <Form {...form}>
        {/* noValidate: иначе браузер сам блокирует submit и RHF не покажет
            локализованное сообщение. */}
        <form noValidate onSubmit={form.handleSubmit(onSubmit, handleInvalid)}>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem className="sm:col-span-3">
                    <FormLabel>{t('common.characterName')}</FormLabel>
                    <FormControl>
                      <Input {...field} maxLength={FIELD_LIMITS.name} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="origin"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('sandbox.origin')}</FormLabel>
                    <FormControl>
                      <Input {...field} maxLength={FIELD_LIMITS.short} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="role"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('sandbox.role')}</FormLabel>
                    <FormControl>
                      <Input {...field} maxLength={FIELD_LIMITS.short} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <FormField
                control={form.control}
                name="might"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('sandbox.stat.might')}</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        type="number"
                        min={1}
                        max={99}
                        value={field.value}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="wits"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('sandbox.stat.wits')}</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        type="number"
                        min={1}
                        max={99}
                        value={field.value}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="space-y-1">
                <div className="text-muted-foreground text-sm">
                  {t('sandbox.total')}
                </div>
                <div
                  className="text-primary text-2xl font-semibold"
                  data-testid="sandbox-create-total"
                >
                  {total}
                </div>
                <p className="text-muted-foreground text-xs">
                  {t('sandbox.totalCalculated')}
                </p>
              </div>
            </div>
          </CardContent>
          <CardFooter className="flex flex-wrap justify-end gap-2">
            {onCancel && (
              <Button type="button" variant="outline" onClick={onCancel}>
                {t('common.cancel')}
              </Button>
            )}
            <Button type="submit">{t('common.createCharacter')}</Button>
          </CardFooter>
        </form>
      </Form>
    </Card>
  );
}
