/** Conventional short forms for labels where space is tight. Truncating a name
 *  ("United States of Am…") hides exactly the part that identifies it; the short
 *  form everyone already uses reads better and fits. Full names stay in tooltips
 *  and the table view. */
const SHORT_NAME: Record<string, string> = {
  "United States of America": "United States",
  "United Kingdom of Great Britain and Northern Ireland": "United Kingdom",
  "Russian Federation": "Russia",
  "Bosnia and Herzegovina": "Bosnia & Herz.",
  "Democratic Republic of the Congo": "DR Congo",
  "Central African Republic": "Central African Rep.",
  "Dominican Republic": "Dominican Rep.",
};
export const shortName = (name: string) => SHORT_NAME[name] ?? name;
