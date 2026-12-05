# Production accounting audit

The recipe explorer quotes one recipe against one house snapshot. The planner quotes a whole batch in integer copper. Both use the same sale calculation and auction fee. A faction auction uses 5%, and a Blackwater auction uses 15%. The model assumes one successful posting per recipe line and rounds each fee down to a whole copper. Listing deposits, failed listings and cancellations are outside the estimate.

## Purchases, sales and inventory

- A confirmed purchase quote covers the requested quantity across visible auction lots. Missing depth retains the known subtotal. For a divisible commodity with enough listed stock, the planner can also project a budget using the last visible price. Actual remaining lots may cost more. Noncommodity stacks without reliable whole-stack prices remain incomplete.
- The current-ask sale estimate uses the lowest listing. The inferred-sales estimate caps that ask at the integer mean for disappearing listings over 24 hours. Demand must cover the units offered for external sale, including other plan lines with the same output. Disappearing listings can also be cancellations. Neither basis records a completed sale.
- Owned units reduce cash expenditure. Profit includes their replacement value. An unpriced or bound reagent can therefore have zero cash required when already owned and have an unknown economic value.
- Each explicit plan line contributes its guaranteed output. Other explicit lines consume that output before the planner buys stock or expands the selected component recipe. Remaining output can also supply inputs of a selected subcraft. Only the unused units from explicit lines go into sale projections. A line with all its output consumed internally contributes zero proceeds even if the intermediate has no listing.
- Component recipes run in whole crafts. Excess units can feed another subcraft in the same tier. Leftover component output stays in stock and generates no projected revenue. Variable yields use the catalog minimum. Additional random output has no assigned sale proceeds.
- Circular material flows require a starting balance and an execution order. Generic plans also cannot prove that a bound intermediate can go from its maker to its consumer. The planner identifies those cases and withholds combined totals. It makes no recursive decisions about which producer, order or alternate material to use.
- Missing recipe costs, sale values, snapshot data and values beyond the safe integer range stay unknown. A precise listing or batch cost still leaves the sale proceeds and profit as estimates.

## Regression coverage

`tests/production.test.mjs`, `tests/planner-regression.test.mjs`, `tests/internal-production.test.mjs` and the market-depth suites cover fees, binding, stock, alternative buy/make paths, per-recipe overhead, partial and deep quotes, inferred demand, minimum yields, explicit transfers, component surplus and unsupported cycles. The fixture numbers come from synthetic markets.

## Acceptance checks

- Add a material producer and a consuming recipe to one plan. Check each line's internally used and externally sold quantities. Check that the shopping list includes only residual inputs.
- Select an intermediate producer whose yield exceeds its requirement. Confirm excess stock creates no sale income and can satisfy a second subcraft in the same tier.
- Increase owned materials and compare cash required against economic profit. Switch between current ask and inferred sales on a thinly traded item. Inspect partial price explanations for the selected snapshot.
