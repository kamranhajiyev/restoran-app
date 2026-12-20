/** The side-by-side screens page: on a computer running `npm run dev` and on the
 *  dev site (a Vercel preview). Never on the live site, the exe or the APK. */
export function screensAllowed(env: Record<string, string | undefined>): boolean {
  return env.NODE_ENV === 'development' || env.VERCEL_ENV === 'preview';
}

/** Only pages of this site: "//other.com" would open a stranger's page in the frames. */
export function screensPath(path: unknown): string {
  return typeof path === 'string' && /^\/(?![/\\])/.test(path) ? path : '/admin?tab=orders';
}
