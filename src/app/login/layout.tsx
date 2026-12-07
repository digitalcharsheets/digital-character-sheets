import type { Metadata } from 'next';

/**
 * Метаданные `/login`: страница клиентская (форма, контексты авторизации), а
 * `metadata` из клиентского модуля Next не читает. Свой заголовок отличает
 * вход от главной — иначе вкладки, история и закладки выглядели одинаково.
 */
export const metadata: Metadata = {
  title: 'Sign in',
  description:
    'Sign in to this instance, create an account or recover access with a recovery phrase.',
  alternates: { canonical: '/login' },
};

export default function LoginLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
