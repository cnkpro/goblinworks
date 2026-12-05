# Your first production plan

This walkthrough takes you from the first price download to a shopping list for one auction house. You can reopen it from **Help → Getting started** inside Goblinworks.

## 1. Find your auction house

Open Goblinworks and choose your **Region**, **Ruleset**, and **Auction house**. For example, an EU character on a PvP realm selling in the Horde auction house would use **Europe (EU) → PvP → Horde**. Select a single house when making a shopping list. The same ingredient can have very different prices in another market.

The first check starts automatically and houses appear as their downloads finish. **Data updates** shows the last local check and any houses awaiting matching feeds. **Snapshot** shows when the selected prices were measured. These times use UTC.

## 2. Compare recipes you can actually sell

Pick your **Profession**. Start with **Crafts per batch** set to 1, **Sale estimate** set to **Recent sales**, and the **Profitable** filter. Search for a recipe or a material you already have. Open a row to inspect the specific ingredient lots and output price.

**Recent sales** caps the selling price at the lower of the current ask and the inferred 24-hour mean. The observed sales volume must cover your batch. **Current ask** shows what your output would be worth at the lowest listing. A posted price is an estimate, and a sale can take time.

Try increasing **Crafts per batch** from 1 to 5. More expensive ingredient lots may lower the margin. A result can become **Unpriced** if the visible lots or recent sales cannot support five crafts. Switch the status filter to **All statuses** to find that recipe again and read the reason in its details.

## 3. Read the profit breakdown

Goblinworks subtracts ingredient purchases, your **Extra cost per craft**, and the auction house fee from the estimated sale value. Extra cost is in copper. The default fee is 5% for Alliance and Horde or 15% for Blackwater. The estimate assumes one successful posting of the batch and excludes losses from expired or canceled auctions.

For example, consider a batch with a 10g sale value, 7g of materials, and 20s of extra crafting cost. A 5% auction fee takes 50s, leaving **2g 30s estimated profit**. These numbers illustrate the calculation. Your selected market supplies the actual prices.

Choose **Sort by → Gold per hour** to compare use of crafting time. Expand **Production speed** to see the cast time or enter a measured time. The rate accounts for cooldowns. Time spent collecting materials, traveling, and waiting for buyers is additional.

## 4. Save a recipe and plan a batch

Click the star beside a recipe, then open **Favorites**. Change houses to see how its economics change. The star belongs to the recipe across markets. If a favorite seems to disappear, clear the profession or search filter.

Open the recipe in your chosen house and select **Add to production plan**. The **Production plan** tab opens for that market. Add another recipe the same way, or adjust the number of crafts in the plan. Shared ingredients are priced together against the available lots.

Under **Buy or make components**, select a recipe for a component you want to produce. Goblinworks expands one level of materials and rounds up to whole subcrafts. Excess output remains surplus. The plan leaves it out of projected sales.

In **Material shopping list**, enter the quantity you already own under **Owned**. **Cash required** falls as you supply your own materials. Estimated profit still counts those materials at their auction value. Click **Copy shopping list** to take the outstanding quantities into the game.

## 5. Let the app handle the next update

Leave Goblinworks running or minimized. For background updates, select **Market → Keep updating when window closes**. Use **Show Goblinworks** in the menu bar or system tray to reopen it. **Quit Goblinworks** ends background updates. To start it when you sign in, enable **Market → Open at login** after moving the app to its permanent location.

When the feeds disagree, Goblinworks checks the delayed houses about every five minutes. **Stale snapshot** identifies a retained matched book. **Limited auction depth** identifies a preview from one source that can verify only some purchase quantities. Offline, the last saved prices remain usable. After reconnecting, use **Data updates → Refresh prices now** if you want an immediate check.

## 6. Put the profit estimate on your in-game recipes

Open **WoW addon** in the desktop app. Choose the **Region**, **Auction house**, and **Sale estimate** you want to use in game. For a first comparison, choose the same house and basis in the desktop explorer and set **Crafts per batch** to 1. The addon quotes one craft, including its whole output and any **Extra cost per craft** you entered.

Click **Install and connect…**. In the folder picker, select the WoW Forever game folder named `_forever_` or its `Interface/AddOns` folder. The app installs Goblinworks and writes the estimates for your chosen market. You can check the saved market, snapshot time, and export status in the same dialog.

After the first install, restart the game, enable **Goblinworks** in the character selection screen’s **AddOns** list, and enter the world. Select a recipe in the built-in profession window or hover a recipe scroll you recognize. Its Goblinworks estimate uses your desktop house. If an input or sale is unpriced, the description explains why a profit estimate is unavailable. Use `/goblinworks` in chat to see which market snapshot the game loaded.

The desktop app rewrites the export as prices change. Type `/reload` in game whenever you want the new numbers. A full game restart also loads them. To change the tooltip market, choose **WoW addon → Save market**, then `/reload`. Browsing other houses in the explorer does not switch the addon’s house.

**To stop syncing**, choose **Disconnect** in **WoW addon**. The last export stays in your game folder. You can disable Goblinworks in the game’s AddOns list.

## If you need to troubleshoot

**No recipes in the table.** Choose **All statuses**, clear search, and start with one craft. Look at **Data updates** to check whether the first market download has finished.

**The recipe has no selling price.** Open its details. A direct-service enchant, a bind-on-pickup output, a missing listing, or insufficient recent sales can all prevent an auction profit estimate.

**A fresh check still shows the same snapshot.** The providers may still be serving the same hour. Goblinworks advances a matched house when both timestamps agree. A manual check cannot make the source publish sooner.

**My website favorites are missing.** The desktop app uses its own profile. Save your desktop favorites with the stars. A CSV exported from the market explorer is a report for a spreadsheet. The optional CSV import accepts the legacy Cooking scanner format.

**I want to back up my plans.** Quit Goblinworks, including its tray process, then copy its entire profile folder. On macOS, look in `~/Library/Application Support/Goblinworks`. On Windows, look in `%APPDATA%\Goblinworks`. Restore the backup to the same location while Goblinworks is closed.
