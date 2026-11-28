/**
 * Canonical Postcrossing page for a postcard.
 *
 * These pages are public: postcrossing.com/robots.txt disallows /postcards/ for
 * general crawlers ("needless load") but explicitly allows the social-preview
 * bots (Twitterbot, Slackbot, facebookexternalhit and friends), which are never
 * signed in. Our links carry rel="nofollow" to respect that crawl intent.
 */
export const cardUrl = (id: string) => id.startsWith("DEMO-") ? "#" : `https://www.postcrossing.com/postcards/${id}`;

export const CARD_LINK_REL = "noopener noreferrer nofollow";
