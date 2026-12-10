import SiteInfo from './SiteInfo'

// The footer of the site's own pages: the Institute, its contacts and links.
// Dark on the public pages; light on the administrators' sandstone pages.
export default function Footer({ tone = 'dark' }) {
  return <SiteInfo tone={tone} />
}
