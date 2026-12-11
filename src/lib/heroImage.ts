/** Keep the server preload and the client image on the same transformed URL. */
export function sizedHeroImage(src: string, width: number, height: number): string {
  try {
    const url = new URL(src);
    const publicPath = '/storage/v1/object/public/';
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.supabase.co') || !url.pathname.startsWith(publicPath)) return src;
    url.pathname = `/storage/v1/render/image/public/${url.pathname.slice(publicPath.length)}`;
    url.searchParams.set('width', String(width));
    url.searchParams.set('height', String(height));
    url.searchParams.set('resize', 'contain');
    url.searchParams.set('quality', '80');
    return url.toString();
  } catch {
    return src;
  }
}

export const desktopHeroImage = (src: string) => sizedHeroImage(src, 1920, 823);
export const mobileHeroImage = (src: string) => sizedHeroImage(src, 1200, 1200);

interface HeroImageVariants {
  image_url: string;
  image_url_mobile: string | null;
  image_url_dark: string | null;
  image_url_mobile_dark: string | null;
}

/**
 * The pictures for the current theme. `optimised: false` gives the uploaded originals: the page falls back to them if the
 * size-optimised URL fails (the image service down, or over its limits), so the banner is never left empty.
 */
export function heroImageSources(slide: HeroImageVariants, dark: boolean, optimised = true) {
  const desktop = (dark && slide.image_url_dark) || slide.image_url;
  const mobile = (dark && (slide.image_url_mobile_dark || slide.image_url_dark)) || slide.image_url_mobile;
  if (!optimised) return { desktop, mobile };
  return { desktop: desktopHeroImage(desktop), mobile: mobile ? mobileHeroImage(mobile) : null };
}
