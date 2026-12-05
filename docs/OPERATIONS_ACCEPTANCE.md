# Manufacturing and operations acceptance

Use a disposable local factory or export a backup before testing transfers and manual confirmations. Market data is time sensitive. Keep the selected region, house and snapshot visible while comparing estimates.

## Alpha 1.4

- [ ] From Explorer select a recipe, open Production Plan and switch from the compact plan to the manufacturing chain. Enter the desired count of finished units.
- [ ] Expand each component. Verify the source, assigned character and dependencies. For a known example, Cured Rugged Hide uses one Rugged Hide and one Refined Deeprock Salt and yields two hides. Request one and inspect the projected spare hide.
- [ ] Give two same-realm Horde characters complementary professions, access to the required tools and a physical ingredient. Compare buying the intermediate, consuming stock and making it. Try selecting a character from a different realm.
- [ ] Assign an intermediate to another eligible crafter and a final delivery to a banker. Check the consolidated shopping list, transfers and operation order.
- [ ] Confirm the sale estimate includes only the explicitly external outputs and the correct house cut. Remove an ingredient price and verify the uncertain total. Compare a historical cost of zero with an unrecorded cost.
- [ ] Save and reopen the plan, reserve stock and try reserving the same lot for another plan. Edit or release the original and inspect the available balance. Inspect a synchronized stock conflict before committing more units.
- [ ] Return to compact planning and Explorer. Check that the selected market, favorite recipes and existing compact plan still work.

The automated four-character fixture uses the older Bramblewood Belt recipe (spell 28474), Cured Rugged Hide, Refined Deeprock Salt and Enchanted Leather. Its synthetic prices and inventory exercise a full recursive plan without accessing a player's account. The separate Electron smoke drives Ghostweave Vest through the visible plan controls.

## Alpha 1.5

- [ ] Approve a saved chain. Inspect its character assignments, priority, target date, frozen quote and committed gold. Try a second order against the same stock or an insufficient payer balance.
- [ ] Enter normal gameplay hours and a time zone. Add an unavailable date and a maximum session length. Compare Today's tasks, Upcoming and the timeline. Inspect a transfer with an unknown arrival time.
- [ ] Open the cooldown portfolio. Verify that two characters with the same shared group have independent schedules. Compare per-use profit and profit per cooldown day. Try an unknown cooldown, record a manual reading and inspect it again.
- [ ] Compare waiting for the Salt Shaker with purchasing Refined Deeprock Salt or assigning an eligible second producer. Check the additional cash and time, including unknown times.
- [ ] Change demand share, exposure, protected cash and objective. Review the reasons next to each suggestion and the partially priced list. Dismiss one suggestion and approve another. Inspect new commitments.
- [ ] Copy a character's session tasks. If the addon is linked, refresh the game with `/reload` and read `/goblinworks tasks` on that character. Confirm completed purchases, transfers and crafts individually in the desktop app.
- [ ] Attempt to confirm a future cooldown cast early. Confirm a cast after it actually finishes. Repeat for a multi-cast order, observing the separate recovery after each actual use.
- [ ] Import a newer complete bag observation, then an older or partial reading. Check for duplicate stock, stale cooldown resets, and unresolved reservation conflicts.
- [ ] Reprice an order with a newer compatible book. Inspect ingredient, output, demand and profit changes alongside the frozen original. Check pausing, resuming, cancelling and restart persistence. Verify that listing an item does not record a sale.

Live client sign-off requires a logged-in player with the relevant professions or the device. Native CI and synthetic API fixtures cover desktop and addon behavior separately from this live check.
