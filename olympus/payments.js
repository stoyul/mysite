// A product can point to a published landing page or a hosted payment link.
export function productDestination(product,links={}) {
  if (!product) return null;
  const destination = links[product.id] ?? product.url;
  if (!destination) return null;
  try {
    const url = new URL(destination);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
