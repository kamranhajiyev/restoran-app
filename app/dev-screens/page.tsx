// npm run screens: one page that shows a page of this site at several phone,
// tablet and laptop sizes side by side. Only on `npm run dev` and the dev site —
// the live site answers 404, so it never reaches customers.
import { notFound } from 'next/navigation';
import { screensAllowed, screensPath } from '@/lib/dev-screens';
import ScreensView from './ScreensView';

export default async function DevScreensPage({ searchParams }: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { path } = await searchParams;
  if (!screensAllowed(process.env)) notFound();
  return <ScreensView start={screensPath(path)} />;
}
