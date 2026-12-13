/**
 * The link preview route between the page and our server (server/linkPreview.ts). A browser can't
 * read another site's page, so our server fetches it, as LinkPresentation does on the Mac.
 */

export const linkPreviewPath = '/api/link-preview'

/** What a page says about itself: its title, and its icon as a small `data:` URL. */
export interface LinkPreviewInfo {
  title: string | null
  icon: string | null
}
