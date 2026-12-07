// For the link that follows a RequestQuoteButton in a clinic card. It keeps its
// own look until a quote button is rendered before it, then becomes the
// secondary action. Kept out of the client module so server pages can use it.
export const AFTER_QUOTE_BUTTON = 'peer-enabled:border peer-enabled:border-gray-300 peer-enabled:bg-white peer-enabled:text-gray-700 peer-enabled:hover:bg-gray-50';
