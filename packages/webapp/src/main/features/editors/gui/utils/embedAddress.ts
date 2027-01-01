/**
 * The address to show in a frame for what the user pasted, or '' if it cannot be shown: only https pages can.
 * YouTube and Vimeo refuse to show the page of a video in a frame, so its link becomes the player's address.
 */
export function embedAddress(pasted: string): string {
  const text = pasted.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' || !url.hostname.includes('.')) return '';

  const host = url.hostname.replace(/^(www|m)\./, '');
  const [first, second] = url.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' || host === 'youtube.com') {
    const video = host === 'youtu.be' ? first
      : first === 'watch' ? url.searchParams.get('v')
        : ['shorts', 'live'].includes(first) ? second : null;
    if (!video) return url.href;
    const start = parseInt(url.searchParams.get('t') ?? '', 10);
    return `https://www.youtube.com/embed/${encodeURIComponent(video)}${start ? `?start=${start}` : ''}`;
  }
  if (host === 'vimeo.com' && /^\d+$/.test(first ?? '')) {
    // The second part is the key of a video that is not listed
    return `https://player.vimeo.com/video/${first}${second ? `?h=${encodeURIComponent(second)}` : ''}`;
  }
  return url.href;
}
