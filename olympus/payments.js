// A product can point to a published landing page or a hosted payment link.
export function productDestination(product) {
  if (!product?.url) return null;
  try {
    const url = new URL(product.url);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
