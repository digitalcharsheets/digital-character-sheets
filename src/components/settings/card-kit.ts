/**
 * Общие примитивы карточек настроек: каркас, поля и статусы.
 *
 * Карточек в /settings несколько, и каждая начинается с одного и того же
 * списка импортов. Один вход держит их в согласии (например, `Label` и
 * `PasswordInput` рядом), а не заставляет повторять список в каждом файле.
 * Здесь только реэкспорт: своих правил и состояния у модуля нет.
 */
export { Alert, AlertDescription } from '@/components/ui/alert';
export { Badge } from '@/components/ui/badge';
export { Button } from '@/components/ui/button';
export {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
export { Checkbox } from '@/components/ui/checkbox';
export { Input } from '@/components/ui/input';
export { Label } from '@/components/ui/label';
export { PasswordInput } from '@/components/ui/password-input';
