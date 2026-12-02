# PickPath Google Search visibility and ongoing SEO

## SEO foundation shipped December 2026

- Nine public canonical URLs in `sitemap.xml` (home, guides hub, three real user guides, support, privacy, terms, contact).
- Homepage title, description, visible H1, internal guide links, Open Graph and Twitter share metadata.
- Google-compatible `MobileApplication` schema with zero-price USD `Offer`, Android availability and the real Google Play URL; no fabricated reviews or rating stars.
- Three people-first guides explaining **store-based grocery lists**, **learned item order**, **offline lists and manual backup/restore** without claiming indoor GPS or automatic store data.
- BreadcrumbList and Article JSON-LD on the three guides.
- Footer/header links between pages, crawlable HTML, accurate privacy policy, and separate `noindex` on 404, confirmation and unsubscribe.
- Fonts requested in page head in parallel rather than through a CSS `@import` waterfall; below-the-fold screenshot lazy-loaded.
- The Google Tag Manager **web container** snippet is normalized across all indexable public pages using existing ID `GTM-N86MPN5V`. The confirmation and unsubscribe pages deliberately have **no analytics** so token query parameters are not tracked.

The site is hosted by GitHub Pages on DNS-only Cloudflare A records. Do not switch apex DNS to proxied or alter the separate `api.pickpathshopping.com` Worker when making SEO changes.

## Google Search Console: actions required after deployment

The Search Console property was previously verified and the initial sitemap submitted. Revisit [Google Search Console](https://search.google.com/search-console) for the actual property:

1. Under **Sitemaps**, resubmit `https://pickpathshopping.com/sitemap.xml` (or inspect its existing submitted status).
2. Under **URL inspection**, inspect `https://pickpathshopping.com/` and each new guide URL. Use **Test live URL** to confirm Google can fetch and render each page. Where eligible, select **Request indexing** for new/updated important pages.
3. In **Page indexing**, check for `Discovered - currently not indexed`, `Crawled - currently not indexed`, `Alternate page with proper canonical tag`, `404`, and redirects. Treat reports per page and verify canonical selections.
4. Run the [Rich Results Test](https://search.google.com/test/rich-results) for the homepage. Google recognizes supported Software App schema, but **neither indexing nor rich-result display is guaranteed**.
5. In **Performance → Search results**, review branded and non-branded queries, impressions, average positions and CTR at 7/28/90 days. Compare page-level performance rather than guessing from Google search snippets. Search Console metrics lag; don't interpret a few hours of zero impressions as a broken install.
6. Use [Tag Assistant](https://tagassistant.google.com/) to verify the GTM container and check whether a published GA4 measurement tag is configured in the existing container. A GTM snippet alone is not proof GA4 is collecting events.

### Suggested non-paid search content cadence

Publish **one genuinely helpful, original PickPath guide or tutorial per week** based on actual app functionality and repeated shopper questions. Prioritize real app screenshots, tested instructions, clear author/developer attribution, and internal links to related guides and the Play listing. Avoid scaled-out generic AI articles, fabricated comparison reviews, keyword stuffing, made-up customer ratings, or fake local store pages.

Search topics worth evaluating using **actual Search Console impressions**, not assumed search volumes: "grocery list by store", "grocery list in aisle order", "offline grocery list Android", "grocery list app that learns stores", "backup grocery list on Android". Update real pages as features change.

### Editorial rules and maintenance

- Android is public and free. The iOS version is still planned; never claim Apple App Store availability until launch.
- List routing relies on placements the user records. Never imply live indoor maps, universal store maps, retailer inventory feeds, or GPS navigation.
- The current app stores core shopping data locally and backs up manually to JSON. Import **replaces** the receiving phone's database.
- Only set sitemap `lastmod` when the corresponding page has changed significantly. Don't update it daily or generate fake dates.
- When adding a guide: give it a canonical URL, a unique title and snippet, appropriate schema, links from the guide hub and at least one related page, and add it to sitemap. Keep the page mobile readable.
- Confirmation and unsubscribe pages must stay `noindex`, **out of sitemap**, and without third-party tracking. Never publish tokens or subscriber addresses in source control or analytics.
- Run `node --test tests/*.test.mjs` locally or check the GitHub Actions SEO audit before merging.

**Limitations:** The source audit and CI verify code-level SEO, but they cannot report actual Google rankings, live PageSpeed field data, DNS canonical redirects or search indexing status. Those require Search Console and Google tools. SEO improvements help discovery and relevance, not guaranteed ranking or immediate traffic.
