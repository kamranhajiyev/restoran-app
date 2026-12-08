// npm run screens: one page that shows a page of this site at several phone,
// tablet and laptop sizes side by side. Only on `npm run dev` — the live site
// answers 404, so it never reaches customers.
import { notFound } from 'next/navigation';
import ScreensView from './ScreensView';

export default async function DevScreensPage({ searchParams }: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (process.env.NODE_ENV !== 'development') notFound();
  const { path } = await searchParams;
  return <ScreensView start={typeof path === 'string' && path.startsWith('/') ? path : '/admin?tab=orders'} />;
}
