import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Ensures every route navigation opens cleanly at the very top of the viewport.
 */
export function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname]);

  return null;
}
