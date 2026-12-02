import { useEffect } from 'react';
import { router, usePathname, type Href } from 'expo-router';

/**
 * Back navigation that returns to where you actually came from.
 *
 * Detail screens live in their section's stack (Accounts, Buckets) with the section list anchored
 * underneath, and each section resets to its list when you leave its tab (`popToTopOnBlur`). That
 * keeps tabs from reopening on stale pages, but a plain stack "back" from a detail opened on Home
 * would land on the Buckets list. So the in-app back button follows the pages you visited instead.
 */
let visited: string[] = [];

/** Mount once (root layout) to record visited paths. */
export function useTrackVisitedPaths() {
  const path = usePathname();
  useEffect(() => {
    if (visited[visited.length - 2] === path) visited.pop(); // went back
    else if (visited[visited.length - 1] !== path) visited.push(path);
    if (visited.length > 50) visited = visited.slice(-50);
  }, [path]);
}

const section = (path: string) => path.split('/')[1] ?? '';

export function goBack() {
  const current = visited[visited.length - 1];
  const previous = visited[visited.length - 2];
  if (current !== undefined && previous !== undefined && section(previous) !== section(current)) {
    router.navigate(previous as Href); // came from another section: return there
  } else if (router.canGoBack()) {
    router.back();
  } else {
    router.replace('/');
  }
}

/** Open an account or bucket detail screen, with its section's list underneath. */
export function openDetail(href: string) {
  router.push(href as Href, { withAnchor: true });
}
