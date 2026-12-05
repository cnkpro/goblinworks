# Getting started with Goblinworks

Use this guide to see your first recipe profit in WoW Forever, then compare recipes and make a shopping list. The guide is also available offline in **Help → Getting started** inside the desktop app.

## 1. Open Goblinworks on your computer

Get the bundle for your computer from https://cnkpro.github.io/goblinworks/. Each platform download includes the desktop app and its matching WoW addon.

**Mac with Apple silicon or Intel.** Open **Apple menu → About This Mac** to find your chip or processor. Choose the matching Mac download. On macOS 13 or later, unzip it, move **Goblinworks.app** to **Applications**, and open it.

**Windows x64.** Right-click the ZIP and choose **Extract All**. Move the entire **Goblinworks** folder to a permanent location, then open **Goblinworks.exe** inside it. The supporting files need to stay beside the executable.

## 2. Install the included addon

Open **WoW addon** in the desktop app. Choose the **Region**, **Auction house**, and **Sale estimate** for your character. For example, an EU character selling at a Horde auction house on a PvP realm would choose **Europe (EU)** and the **PvP · Horde** house.

Click **Install and connect…**. Select the game folder named `_forever_` or its `Interface/AddOns` folder. On a Mac the game is often under **Applications → World of Warcraft**. On Windows use the folder where Battle.net installed World of Warcraft. The app copies the addon and exports your selected market. The dialog shows the connected folder, exported market, and price snapshot. Leave the app running for the first price download.

## 3. Check a recipe in WoW

Restart WoW after the first installation. Enable **Goblinworks** in the character selection screen’s **AddOns** list and enter the world. Open a profession and select a recipe. Its description now includes **Goblinworks estimated profit per craft**, the market, and the snapshot time. You can also hover a supported recipe scroll or pattern. An unpriced entry explains which piece of information is missing.

The addon uses the prices loaded when WoW starts or reloads its interface. As the desktop app receives new prices, type `/reload` in chat to bring them into the game. Use `/goblinworks` to check which market and snapshot WoW loaded. If you change your tooltip market, choose **WoW addon → Save market** on the desktop, then `/reload` in WoW.

## Compare your markets on the desktop

Open Goblinworks and choose your **Region**, **Ruleset**, and **Auction house**. For example, an EU character on a PvP realm selling in the Horde auction house would use **Europe (EU) → PvP → Horde**. Select a single house when making a shopping list. The same ingredient can have very different prices in another market.

The first check starts automatically and houses appear as their downloads finish. **Data updates** shows the last local check and any houses awaiting matching feeds. **Snapshot** shows when the selected prices were measured. These times use UTC.

## Compare recipes you can sell

Pick your **Profession**. Start with **Crafts per batch** set to 1, **Sale estimate** set to **Inferred sales (24h)**, and the **Profitable** filter. Search for a recipe or a material you already have. Open a row to inspect the specific ingredient lots and output price.

**Inferred sales (24h)** caps the selling price at the lower of the current ask and the inferred 24-hour mean. The provider infers volume from changes between hourly listings. That volume must cover your batch. **Current ask** shows what your output would be worth at the lowest listing. A posted price is an estimate, and a sale can take time.

Try increasing **Crafts per batch** from 1 to 5. More expensive ingredient lots may lower the margin. A result can become **Unpriced** if the visible lots or recent sales cannot support five crafts. Switch the status filter to **All statuses** to find that recipe again and read the reason in its details.

## Read the profit breakdown

Goblinworks subtracts ingredient purchases, your **Extra cost per craft**, and the auction house fee from the estimated sale value. Extra cost is in copper. The default fee is 5% for Alliance and Horde or 15% for Blackwater. The estimate assumes one successful posting of the batch and excludes losses from expired or canceled auctions.

For example, consider a batch with a 10g sale value, 7g of materials, and 20s of extra crafting cost. A 5% auction fee takes 50s, leaving **2g 30s estimated profit**. These numbers illustrate the calculation. Your selected market supplies the actual prices.

Choose **Sort by → Gold per hour** to compare use of crafting time. Expand **Production speed** to see the cast time or enter a measured time. The rate accounts for cooldowns. Time spent collecting materials, traveling, and waiting for buyers is additional.

## Save a recipe and plan a batch

Click the star beside a recipe, then open **Favorites**. Change houses to see how its economics change. The star belongs to the recipe across markets. If a favorite seems to disappear, clear the profession or search filter.

Open the recipe in your chosen house and select **Add to production plan**. The **Production plan** tab opens for that market. Add another recipe the same way, or adjust the number of crafts in the plan. Shared ingredients are priced together against the available lots.

A batch can use up the cheapest auctions even when one craft is easy to price. For stackable commodities, Goblinworks automatically checks more price levels from the same auction house and snapshot. If it finds enough units, the cash and profit figures update in place. If only some units have confirmed prices, the shopping list shows how many are covered. When enough units are listed, the plan can also show a provisional budget using the last visible price for the remainder. Higher-priced auctions can raise the actual cost.

Under **Buy or make components**, select a recipe for a component you want to produce. Goblinworks expands one level of materials and rounds up to whole subcrafts. Excess output remains surplus. The plan leaves it out of projected sales.

In **Material shopping list**, enter the quantity you already own under **Owned**. **Cash required** falls as you supply your own materials. Estimated profit still counts those materials at their auction value. Click **Copy shopping list** to take the outstanding quantities into the game.

## Set up My Factory

Open **My Factory → Characters → Add character**. Give each character an account label, realm, region, ruleset and faction. A shared physical realm matters even when several realms use the same price feed. Add professions one at a time and enter their current and maximum skills, such as a Hunter with Herbalism and Skinning, an Alchemist with Leatherworking, and a Tailor with Enchanting. Leave unobserved values blank. Open **Tools, stations and progression** to record available crafting stations, tools, reputation and cooldowns. An archived profile keeps its recipes. Enable **Include archived** to restore it or permanently delete it.

Open **Known recipes**, select a character, then search by name or catalog ID. Choose **Learned** or **Not learned** on an individual recipe. To make a bulk change, filter by profession, select a page or all matching recipes, choose the new state and confirm the count. Select **Unknown** to clear a manual assertion. Profession skill alone cannot establish which recipes the character learned. Recipe IDs removed from a later catalog remain visible under **Retired recipes**.

Open **Opportunities** and choose the character's faction house or Blackwater. The dashboard compares one craft at the selected house using the same overhead and output basis as the explorer. **Best eligible opportunities** requires a profitable quote and no recorded blockers. A second list explains missing requirements and unknown prerequisites. Cooldown recipes and explicitly unlearned profitable recipes have their own lists. Choose **Add to plan** to assign an eligible recipe to the selected character. The market explorer also has character filters and supports unassigned planning.

Choose **Factory data → Export JSON** to move or back up your characters and recipe ownership. **Import JSON** validates the file before replacing your local factory. **Restore backup** retrieves the previous local save. Market favorites and the draft production plan use your existing desktop profile.

## Record warehouse stock and find recipes for it

Open **My Factory → Warehouse → Add stock**. Choose the owner and storage location, search for the item or enter its numeric ID, and record its quantity and binding. Use a separate entry for a lot with a different acquisition cost. Leave the unit cost blank when you do not know what you paid. A strategic reserve holds back a chosen quantity from automatic allocation. Manual bags or bank counts override imports of that character’s item at that location until you remove them.

**Historical cost** is the acquisition cost you recorded. **Replacement** prices the recorded quantity against visible buyable lots. **Estimated liquidation** values saleable units in that market after the auction fee. A partial market or insufficient inferred demand can leave a value unknown. The account overview groups matching inventory before calculating liquidation and shows partial coverage when only some holdings can be priced.

Select **Find recipes** on a stock entry, such as Rugged Leather, and choose a manufacturing character. The list comes directly from the catalog’s ingredient index. Each recipe shows quantities required for one craft, recorded usable stock, missing ingredients, extra cash, estimated economic profit, inferred demand and what the same raw units would sell for. Compare the proceeds and eligible character before adding a recipe to the plan. Mail and auction stock remain visible separately and require collection before automatic use. Cross-character supplies depend on realm, ruleset, faction and binding.

In the production plan, assign a crafter to apply available warehouse stock. The planner shows shopping quantities and transfers. A manual quantity overrides automatic allocation for that item. Approving a plan reserves its allocated stock. Keep separate plans for independent runs, then release or cancel a reservation when the run changes. **Warehouse → Approved plan reservations** also releases a hold. Release a reservation before reducing its stock. A released reservation makes the units available again.

## Build a manufacturing chain

Open **Production plan → Manufacturing chain**. Select a recipe from your compact plan or search for a product by name or recipe ID. Enter the number of **finished units** you want. Goblinworks rounds each stage up to whole crafts using its guaranteed yield. Choose the final crafter and, if needed, a distribution character. The market, sale basis and snapshot time appear above the product.

For example, to plan two **Ghostweave Vests**, record a Tailor who knows Ghostweave Vest and Bolt of Runecloth, and an Alchemist who knows Ghost Dye and has access to a Fermenter. Choose **Make eligible intermediates**, then expand Ghostweave Vest and Ghost Dye in the tree. Each stage shows the maker, raw materials, eligible stock and any extra output. Use **Source and producer** on a component to change its supplier or assign a particular qualified character. Use **Warehouse stock** to keep an ingredient, consume it first or let your strategy decide. Binding, realm and faction can restrict transfers.

Open **Compare strategies** for immediate cash, economic cost, expected sales, estimated profit, transfers, craft time, cooldowns and blockers. Open **Cost breakdown** for recorded acquisition cost and the proceeds you could have earned from selling your stock. Missing prices, demand, prerequisites or source quantities appear under **Requirements and assumptions**. A manual gathering step can remain unpriced until you have the materials. Use the shopping list for external purchases and the production sequence for ordered instructions. Surplus is held for the warehouse unless you explicitly plan a sale.

Enter a chain name and choose **Save chain** to keep the calculation, or **Save and reserve stock** to hold available physical lots for it. Planned outputs and transfers appear in the sequence. Reopen a named chain using **Saved chains** to inspect its original calculation, including its market and quote time. **Edit & reprice** evaluates current prices and stock in that same house. Review the result before saving. Release stock or delete a chain to return its holds to other plans.

## Schedule and run a production order

Open **My Factory → Operations → Play windows**. Select your timezone, add the weekdays and hours you normally play, and enter any unavailable dates. Set a maximum session length if you want one. Optional durations for purchases, transfers and listing describe how long those steps normally take you. A separate delivery delay lets you allow for arrival and collection. Blank duration fields keep the corresponding completion time unknown.

Open a saved manufacturing chain and choose **Review production order**, or select it in **Operations → Orders**. Review the quantity, house, original price snapshot and expected cash. Set a maximum total spend in copper, a priority and an optional target time, then choose **Review approval… → Approve order**. Approval reserves physical stock, commits the estimated spending to each paying character, and records the original calculation. A missing purchase quote, insufficient funds or an unresolved competing cooldown can prevent approval. Review the saved chain, correct its source or price, then try again.

**Today** shows ready work, tasks later in your chosen day and blockers. Copy the **Session checklist** for character-specific instructions. **Upcoming** combines upcoming work and cooldown releases. **Timeline** groups scheduled operations by date and shows your next play windows. An estimated finish can change when a prerequisite is delayed. Unknown transfer arrivals or durations remain visible. Each task links to its order.

After performing a step in WoW, open its order and choose **Record actual…**. Enter the actual unit count and any requested purchase or crafting cost in copper. Leave the completion time blank to record it now, or enter an earlier game time in the selected timezone. Confirm each timed cast separately. The app updates the reserved inputs, produced stock and applicable cooldown. Confirming a listing moves units to the character’s auction inventory. A sale and its proceeds require separate evidence. A newer bag or bank observation can identify a discrepancy for you to reconcile.

Select **Reprice against latest snapshot** to compare the original approved bill with current compatible purchases, sale proceeds, profit and changed constraints. Pausing an order keeps its commitments. Cancelling releases its outstanding holds and preserves the steps you already confirmed.

## Track cooldowns and select the next job

In **Operations → Cooldowns**, select your region, house and sale basis. Group by character, profession, shared capacity, availability or profit. Expand an action for ingredient requirements, available and reserved stock, source and verification time, estimated profit per cooldown day and potential uses in seven days. Recipes in the same recorded cooldown group compete for the same character’s capacity. The Salt Shaker action requires the recorded tool. If the game API cannot supply a reliable observation, inspect the cooldown in WoW and choose **Record observed availability…**. Save the next available time, or the current time if you verified it is ready. Reload or log out after viewing supported cooldowns to write addon observations for desktop import.

For a cooldown-limited component, open **Manufacturing chain → Compare sources** on that item. Compare buying the required quantity with manufacturing on each eligible character. The alternatives show estimated cash, economic cost, active crafting time and known capacity delays. Change **Source and producer** to try another route. Waiting has a time consequence and carries no automatic gold penalty.

Open **Operations → Recommendations** and select the intended house. Choose profit, spending, stock processing, available cooldowns or profit per active hour as your objective. Set a horizon, protected cash balance per payer, maximum batch, maximum unsold output, quote-age limit and share of the house’s inferred sales. **Apply limits** saves these settings. Read the reasons and capital estimate before choosing **Save proposal…**, or **Dismiss** to remove a suggestion from this session’s list. A saved proposal becomes a production commitment only after order approval. Incomplete prices and other excluded candidates are available separately.

## Import game observations

Connect the game under **Market explorer → WoW addon** and enable Goblinworks in WoW. Open each relevant profession window and visit the bank to include its accessible contents. Type `/reload` or log out to write SavedVariables. In **My Factory → Character sync**, check the connected installation, last successful import, record counts and warnings. Choose **Import saved observations** for an immediate check. The desktop also checks saved observations automatically while running.

For a new observation, choose its correct ruleset and, if needed, region. Match it to a local character when the identity agrees. Profession and recipe discovery is additive. If you forget a profession or recipe, edit your character or mark the recipe **Not learned**. Manual edits take precedence. An unopened bank or incomplete profession scan leaves earlier observations intact. The status panel identifies partial scans and older observations. A stock discrepancy means the game observed less than a held quantity. Release conflicting holds, adjust any strategic reserve, and import again before allocating those units. Mail and auction inventory can be maintained manually.

On **Overview**, known liquid gold covers characters with a recorded balance. Market figures use each character’s concrete faction house. The active draft shows missing materials after applicable stock, cooldowns show recorded timestamps, and market and character update times are reported separately.

## Let the app handle the next update

Leave Goblinworks running or minimized. For background updates, select **Market → Keep updating when window closes**. Use **Show Goblinworks** in the menu bar or system tray to reopen it. **Quit Goblinworks** ends background updates. To start it when you sign in, enable **Market → Open at login** after moving the app to its permanent location.

When the feeds disagree, Goblinworks checks the delayed houses about every five minutes. **Previous matched book** identifies retained prices. **Stale snapshot** means the snapshot is over two hours old. **Limited auction depth** identifies a preview from one source that can verify only some purchase quantities. Offline, the last saved prices remain usable. After reconnecting, use **Data updates → Refresh prices now** if you want an immediate check.

## Manage the addon connection

**Keep the software current.** Starting with version 1.1.0-alpha.4, Goblinworks checks GitHub when opened and every hour while running. Open **Help → Software updates…** to see your version and check immediately. When a download is ready, keep working until you quit, or click **Restart and update**. If you enabled background updates, select **Quit Goblinworks** in the Market menu or tray to fully exit.

When the new app opens, it updates the addon in your connected game folder and keeps your selected market. If the game drive is disconnected, reconnect it and leave Goblinworks running. Open **WoW addon** to see the installed addon version. If you are logged into WoW, type `/reload` to load updated Lua code. Restart WoW if a release adds new addon files.

**Coming from an earlier version.** Quit the old app and install this release once. Install the Mac app in an Applications folder you can write to, or extract the full Windows folder into a permanent location you own. Open the new app to resume your saved plan and addon connection.

**Compare a tooltip with the app.** In the explorer, choose the same region, house, and sale estimate as your addon, then set **Crafts per batch** to 1. A tooltip quote includes the craft’s whole output and your **Extra cost per craft**. Browsing other houses in the explorer leaves your addon market selected.

**Disconnect.** Under **WoW addon**, choose **Disconnect** to stop exporting. The last export stays in your game folder. You can disable Goblinworks in the game’s AddOns list.

**Manual installation for addon managers.** For a manual copy, the same platform bundle also contains `WoW Addon/Goblinworks/`. Copy that entire inner **Goblinworks** folder to `_forever_/Interface/AddOns/`. Check that `Interface/AddOns/Goblinworks/Goblinworks.toc` exists, then use **Install and connect…** in the desktop app to supply prices. The normal desktop installation handles the copy for you.

## If you need to troubleshoot

**No recipes in the table.** Choose **All statuses**, clear search, and start with one craft. Look at **Data updates** to check whether the first market download has finished.

**The recipe has no selling price.** Open its details. A direct-service enchant, a bind-on-pickup output, a missing listing, or insufficient recent sales can all prevent an auction profit estimate.

**A fresh check still shows the same snapshot.** The providers may still be serving the same hour. Goblinworks advances a matched house when both timestamps agree. A manual check cannot make the source publish sooner.

**My website favorites are missing.** The desktop app uses its own profile. Save your desktop favorites with the stars. A CSV exported from the market explorer is a report for a spreadsheet. The optional CSV import accepts the legacy Cooking scanner format.

**I want to back up my plans.** Quit Goblinworks, including its tray process, then copy its entire profile folder. On macOS, look in `~/Library/Application Support/Goblinworks`. On Windows, look in `%APPDATA%\Goblinworks`. Restore the backup to the same location while Goblinworks is closed.
