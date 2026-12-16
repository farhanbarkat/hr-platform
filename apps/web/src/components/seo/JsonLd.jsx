import { useEffect } from 'react';

/**
 * Injects JSON-LD script tags for the current page. Cleans up on unmount / change.
 */
export default function JsonLd({ data }) {
  useEffect(() => {
    const payload = (Array.isArray(data) ? data : [data]).filter(Boolean);
    const nodes = payload.map((item) => {
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.dataset.opsdeckJsonld = 'true';
      script.textContent = JSON.stringify(item);
      document.head.appendChild(script);
      return script;
    });

    return () => {
      nodes.forEach((node) => node.remove());
    };
  }, [data]);

  return null;
}
