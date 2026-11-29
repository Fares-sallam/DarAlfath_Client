/**
 * «حمّل الآن»: sends the customer to the company links page (the site root, which lists the App Store and Google Play
 * links of the app). A plain link rather than a router one: the store lives under /store, the links page is outside it.
 * Opens in a new tab so a customer in the middle of a book page or checkout keeps their place (the cart is saved anyway).
 */
export default function AppDownloadLink() {
  return (
    <a
      className="digital-note__download"
      href="/"
      target="_blank"
      rel="noopener"
      data-testid="app-download-link"
    >
      حمّل الآن
    </a>
  );
}
