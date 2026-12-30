# Data source research and cost

Prices checked Dec 30, 2026

Using official registries country by country cuts the monthly data and AI cost from about $1,705 to about $800 for 700 screenings. That is about $1.14 per screening. The saving depends on licence approval from five providers, listed below.

The PRD tab uses the recommended setup, with OpenCorporates as the backup.

## Recommended setup against the OpenCorporates setup

| Need | OpenCorporates setup | Per month | Recommended setup | Per month |
| --- | --- | --- | --- | --- |
| Company registry | OpenCorporates Starter | $880 | Direct registry sources, with Didit for other countries | $355 |
| Sanctions | OpenSanctions | $325 | OpenSanctions | $325 |
| Negative news | NewsAPI.ai | $150 | dilisense Adverse Media | $70 |
| AI | $0.50 limit per report | $350 | Haiku 5.5 to sort news, Sonnet 5.6 to write | $50 |
| Company groups | GLEIF | $0 | GLEIF | $0 |
| **Total** |  | **$1,705** |  | **$800** |

The estimate uses 200 new vendors and 500 refreshes, split evenly across the UK, US, Germany, India, UAE and Singapore. Hosting and tax are not included. Rough rates are $1.33 per £, $1.16 per € and ₹90 per $.

At 7,000 screenings a month, the recommended setup costs about $6,100, or $0.87 each.

## Company registry

Registry data is where the choice matters most. Direct sources give better evidence at a lower price, but mean six integrations where OpenCorporates needs one.

### Recommended source for each country

| Country | Source | Price | About per month | What is missing |
| --- | --- | --- | --- | --- |
| UK | [Companies House](https://developer-specs.company-information.service.gov.uk/guides/rateLimiting) | Free, 600 requests per 5 minutes | $0 | Nothing major |
| Singapore | [ACRA open data](https://companydata.com/company-register/singapore/) | Free, commercial use allowed, updated monthly | $0 | Director names and owners. A paid profile starts at S$5.50. |
| India | [FileSure](https://www.filesure.in/api-platform) | ₹5 per call, includes directors | $10 | Shareholders need a ₹330 unlock per company |
| US | [OpenSOSData](https://opensosdata.com/) | $0.10 per live lookup | $15 | Owners. Directors only where the state gives them. |
| Germany | [handelsregister.ai](https://api.skael.de/handelsregister-api-vergleich) | €69 plan, about €0.06 to €0.10 per company with owners | $80 | Nothing major |
| UAE and all others | [Didit Lite](https://didit.me/pricing/business-verification/) | $2.00 per company in the UAE, plus [$0.50 per name search](https://docs.didit.me/standalone-apis/kyb-registry) | $250 | Owners cost extra |

The UAE alone is about 70% of this cost.

### Options compared

| Option | Price | Result |
| --- | --- | --- |
| [OpenCorporates](https://opencorporates.com/plug-in-our-data/) | £225 a month for 500 calls, £660 for 2,500, £1,200 for 5,000 | Good backup. One integration, but a fixed cost and a special licence for client reports. |
| [Didit](https://didit.me/pricing/business-verification/) for every country | About $1,500 a month at this volume | Simple, with directors included, but the most expensive choice |
| [North Data](https://api.skael.de/handelsregister-api-vergleich) | From €500 a month, €1,500 with shareholders | Too costly for Germany alone |
| Middesk and Cobalt (US) | [No public price](https://www.sosfinder.com/blog/secretary-of-state-api-pricing-compared-2026) | Ask for a quote only if OpenSOSData fails testing |
| Kyckr and Topograph | No public price found | Worth a quote at higher volume |
| Scrapers sold on Apify | From about $0.70 per 1,000 companies | Do not use. Many copy other websites, so the source and usage rights are weak. |

## Ownership

Full owner data is not available cheaply in every country, and this affects the sanctions rule for owners holding 50% or more. GLEIF is free but covers only companies with an LEI.

- The UK is free, and Germany is included in the plan above.
- For the US, India, Singapore and the UAE, [Didit’s shareholder check](https://didit.me/pricing/business-verification/) costs $5 to $10 per company.
- Finding the final human owner costs $9 in the US and UAE, $36 in India and $70 in Singapore.

The practical design is a paid “Deep ownership check” that the user can choose for important vendors. Without it, the report must say “owners not checked”.

## Sanctions

OpenSanctions is the best fit because its standard API terms clearly allow use inside a product sold to clients.

| Option | Price | Result |
| --- | --- | --- |
| [OpenSanctions](https://www.opensanctions.org/api) | €0.10 per name, down to €0.067 in the 30,000 bundle and €0.03 in the 500,000 bundle | **Pick.** Over 500 sources, updated 4 times a day. [Use in products is allowed](https://www.opensanctions.org/docs/commercial/faq.md). |
| [dilisense](https://dilisense.com/en/products/adverse-media-screening-api) | €0.10 per call, or €300 a month for 10,000 calls | Strong second choice. One plan could cover sanctions and news for about $350 a month, if a reseller deal allows it. |
| [sanctions.io](https://stockpricealerts.io/best-sanctions-screening-apis) | Reported at $4,299 a year for 50,000 checks | Similar cost. The price comes from a third party, not from the provider’s page. |
| [US Consolidated Screening List](https://www.trade.gov/consolidated-screening-list) | Free | US lists only. Useful as a second check, not enough alone. Its site has also [reported API problems](https://www.trade.gov/data-visualization/csl-search). |

Sanctions cost depends on people, not vendors. The estimate checks the company plus 5 directors or owners, so 4,200 names a month.

## Negative news

dilisense is built for this job: it takes a company name and returns bad news sorted by risk type. A general news API returns all news, and our AI must do that sorting.

| Option | Price | Result |
| --- | --- | --- |
| [dilisense Adverse Media](https://dilisense.com/en/products/adverse-media-screening-api) | €0.10 per call, first 100 a month free | **Pick, if the licence is agreed.** Over 235,000 news sources. |
| [NewsAPI.ai](https://newsapi.ai/plans) | $90 for 5,000 tokens, $150 for 10,000 | Backup. News since 2014 in many languages. |
| [Webz.io Search API](https://webz.io/blog/news-api/best-contextual-news-search-apis-for-ai-in-2026/) | $0.001 per call plus $0.0005 per result | Cheapest, but this API searches only the last 30 days |
| [Perigon](https://perigon.io/blog/webz-io-alternatives) | $1,250 a month for the commercial plan | Too costly for this volume |
| GDELT | Free, [1 request per 5 seconds](https://apidog.com/blog/free-news-api/) | Good for a prototype, too slow and basic for the product |

## AI model

AI should cost about $0.04 per report, so the $0.50 limit in the PRD is a safety cap and not the expected cost.

| Step | Model | Assumed tokens | Cost |
| --- | --- | --- | --- |
| Check and sort articles | Claude Haiku 5.5, $0.10 in and $0.50 out per million tokens | 30,000 in, 3,000 out | $0.005 |
| Write the summary | Claude Sonnet 5.6, $2 in and $10 out per million tokens | 8,000 in, 1,500 out | $0.031 |

The monthly figure of $50 leaves room for retries. Prices are from the [Claude pricing page](https://platform.claude.com/docs/en/about-claude/pricing.md). Token counts are estimates to check in the first tests.

## Licence and reliability checks before signing

Price does not decide this project; permission to show the data to clients does.

| Provider | What the terms or pages say | Action |
| --- | --- | --- |
| OpenSanctions | Use in a client product is allowed through the API | None, unless bulk data is hosted |
| dilisense | [Standard terms](https://dilisense.com/en/terms) limit use to your own customer checks. Reseller deals exist at custom prices. | Get a reseller quote. The $70 may go up. |
| FileSure | Use in your own product is allowed, but the site disclaimer bans redistribution without permission | Get written permission |
| OpenSOSData | Homepage claims all 50 states. An [older company post](https://opensosdata.com/blog/secretary-of-state-api-real-time-business-record-lookups/) lists 11 active areas. | Test real companies in every needed state, and confirm resale rights |
| handelsregister.ai, Didit | Client display rights were not checked | Read the terms and confirm in writing |
| OpenCorporates | Client reports need an [external distribution licence](https://opencorporates.com/legal-information/self-service-api-terms-of-service/) | Confirm if used as backup |

## What to do next

1. Get the client’s real vendor countries. Many UAE vendors would raise the cost, and many UK vendors would lower it.
2. Email dilisense, FileSure, OpenSOSData, Didit and handelsregister.ai about showing data in client reports.
3. Run 20 known companies per country through the free credits, and compare status, directors and address with the official site.
4. Keep OpenCorporates as the fallback if a country source fails the test or refuses the licence.

## Limits of this research

The German prices and the Singapore terms come from comparison sites, not from the providers. The German comparison is written by a competitor. Prices can change, so confirm each one before signing.
