// Her sayfa geçişinde içerik yumuşakça belirir (bkz. globals.css > .kl-page).
export default function Template({ children }) {
  return <div className="kl-page">{children}</div>;
}
