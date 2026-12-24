# Case taxonomy

Every case gets these tags in its `case.md` front matter. The interviewer, analytics and recommendation engine filter on them. Fields with a fixed list use only the values below.

| Field | Values | Notes |
|---|---|---|
| `track` | `consulting`, `pm` | existing |
| `case_type` | `profitability`, `market-entry`, `growth`, `pricing`, `m&a`, `investment`, `cost-reduction`, `operations`, `supply-chain`, `turnaround`, `competitive-response`, `new-product`, `go-to-market`, `guesstimate`, `product-design`, `product-metrics`, `product-strategy`, `root-cause`, `social-impact`, `unconventional` | exactly one; replaces `other` wherever possible |
| `secondary_types` | same list | 0–2 more types |
| `industry_group` | `consumer-fmcg`, `retail-ecommerce`, `technology-software`, `telecom-media`, `financial-services`, `healthcare-pharma`, `automotive-mobility`, `energy-utilities`, `manufacturing-industrials`, `travel-hospitality`, `food-beverage`, `education`, `logistics-transport`, `real-estate-infrastructure`, `agriculture`, `public-sector-social`, `sports-entertainment`, `professional-services`, `other` | exactly one; keep the book's own text in `industry` |
| `skills` | `structuring`, `hypothesis`, `clarifying-questions`, `quant`, `estimation`, `exhibit-reading`, `business-judgement`, `prioritisation`, `creativity`, `synthesis`, `product-sense`, `metrics-definition` | 2–5 the case mainly tests |
| `frameworks` | `profit-tree`, `market-sizing`, `unit-economics`, `break-even`, `customer-journey`, `value-chain`, `porter-five-forces`, `4ps`, `swot`, `bcg-matrix`, `root-cause-tree`, `funnel`, `aarrr`, `cost-benefit`, `due-diligence` | 0–4 that fit naturally |
| `difficulty_est` | `easy`, `medium`, `hard` | the reviewer's estimate; the book's own label stays in `difficulty` |
| `math_intensity` | `none`, `light`, `heavy` | |
| `format` | `interviewer-led`, `candidate-led` | |
| `geography` | `india`, `global`, `other-country` | |
| `est_minutes` | number | typical length, 10–40 |
| `company_style` | `mckinsey`, `bcg`, `bain`, `generic` | only if the book says so; else `generic` |
