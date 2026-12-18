"use client";

/** Update the route's pre-rendered hreflang links when client-loaded content has a canonical query URL. */
export function updateLanguageAlternates(url: string): () => void {
  const languages = ["en", "x-default"];
  const previous = languages.map((language) => {
    const existing = document.head.querySelector<HTMLLinkElement>(`link[rel="alternate"][hreflang="${language}"]`);
    if (existing) {
      const href = existing.href;
      existing.href = url;
      return { element: existing, href, created: false };
    }
    const link = document.createElement("link");
    link.rel = "alternate";
    link.hreflang = language;
    link.href = url;
    document.head.appendChild(link);
    return { element: link, href: "", created: true };
  });
  return () => {
    for (const item of previous) {
      if (item.created) item.element.remove();
      else item.element.href = item.href;
    }
  };
}
