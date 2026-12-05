-- SPDX-License-Identifier: MIT
-- WoW saves this account table on logout or /reload. Snapshot.lua belongs to the desktop.
local function visible(value)
    return not (issecretvalue and issecretvalue(value))
end

local function validText(value)
    if visible(value) and type(value) == "string" and #value > 0 and #value <= 120 then return value end
end

local function number(value, minimum, maximum)
    if visible(value) and type(value) == "number" and value >= minimum and value <= maximum
        and value == math.floor(value) then return value end
end

local function read(fn, ...)
    if type(fn) ~= "function" then return nil end
    local ok, a, b, c, d, e, f, g = pcall(fn, ...)
    if ok then return a, b, c, d, e, f, g end
end

local function confirms(fn, expected, ...)
    local result = read(fn, ...)
    return visible(result) and result == expected
end

local maxTime = 9007199254740991
local function player()
    local timestamp = number(read(GetServerTime), 1, maxTime)
    local guid = validText(read(UnitGUID, "player"))
    local name = validText(read(UnitName, "player"))
    local realm = validText(read(GetRealmName))
    local faction = validText(read(UnitFactionGroup, "player"))
    if not timestamp or not guid or not name or not realm or (faction ~= "Horde" and faction ~= "Alliance") then return end
    local region = validText(read(GetCurrentRegionName))
    if region == "US" then region = "NA" end
    if region and region ~= "EU" and region ~= "NA" then return end
    if GoblinworksAccountData == nil then GoblinworksAccountData = {version = 1, characters = {}} end
    local data = GoblinworksAccountData
    if type(data) ~= "table" or data.version ~= 1 or type(data.characters) ~= "table" then return end
    local row = data.characters[guid]
    if row == nil then
        row = {guid = guid, professions = {}, inventory = {}}
        data.characters[guid] = row
    end
    if type(row) ~= "table" or type(row.professions) ~= "table" or type(row.inventory) ~= "table"
        or (row.region and region and row.region ~= region) then return end
    row.name, row.realm, row.region, row.faction = name, realm, region or row.region, faction
    row.race = validText(read(UnitRace, "player"))
    row.className = validText(read(UnitClass, "player"))
    row.level = number(read(UnitLevel, "player"), 1, 255)
    row.goldCopper = number(read(GetMoney), 0, maxTime)
    row.observedAt = timestamp
    return row, timestamp
end

-- Names used by the build-pinned catalog. Skill-line IDs remain stable across client locales.
local professions = {[129]="First Aid", [164]="Blacksmithing", [165]="Leatherworking", [171]="Alchemy",
    [182]="Herbalism", [185]="Cooking", [186]="Mining", [197]="Tailoring", [202]="Engineering",
    [333]="Enchanting", [356]="Fishing", [393]="Skinning"}

local function observeProfessions(row, timestamp)
    local slots = {read(GetProfessions)}
    local bySkill = {}
    -- The Camelot profession frame supports two primary and five secondary slots; gaps are normal.
    for slot = 1, 7 do
        if number(slots[slot], 1, 65535) then
            local localized, _, rank, maximum, _, _, skill = read(GetProfessionInfo, slots[slot])
            skill = number(skill, 1, 2147483647)
            local name = (skill and professions[skill]) or validText(localized)
            if name then
                local stored = row.professions[name] or {learned = {}, cooldowns = {}}
                stored.name, stored.kind, stored.skillLine = name, slot <= 2 and "primary" or "secondary", skill
                stored.skill = number(rank, 0, 10000)
                stored.maxSkill = number(maximum, 0, 10000)
                stored.observedAt = timestamp
                row.professions[name] = stored
                if skill then bySkill[skill] = stored end
            end
        end
    end
    return bySkill
end

local externalViews = {"IsTradeSkillGuild", "IsTradeSkillGuildMember", "IsTradeSkillLinked", "IsNPCCrafting", "IsRuneforging"}
local function observeRecipes(bySkill, timestamp)
    local api = C_TradeSkillUI
    if not api or not confirms(api.IsTradeSkillReady, true) then return end
    for _, guard in ipairs(externalViews) do
        if not confirms(api[guard], false) then return end
    end
    local base = read(api.GetBaseProfessionInfo)
    if not visible(base) or type(base) ~= "table" then return end
    local id = number(base.parentProfessionID, 1, 2147483647) or number(base.professionID, 1, 2147483647)
    local stored = id and bySkill[id]
    if not stored then return end
    local ids = read(api.GetFilteredRecipeIDs)
    if not visible(ids) or type(ids) ~= "table" then return end
    for _, recipe in ipairs(ids) do
        if number(recipe, 1, 2147483647) then
            local info = read(api.GetRecipeInfo, recipe)
            if visible(info) and type(info) == "table" and visible(info.learned) and info.learned == true
                and number(info.recipeID, 1, 2147483647) == recipe then
                stored.learned[recipe] = true
                -- A nil duration from a successful call is Blizzard's "not on cooldown".
                -- An unsupported or failed call supplies no observation.
                if type(api.GetRecipeCooldown) == "function" then
                    local ok, duration, _, charges = pcall(api.GetRecipeCooldown, recipe)
                    if ok and visible(duration) and visible(charges) then
                        local expires
                        if duration == nil or number(charges, 1, 10000) then
                            expires = timestamp
                        elseif type(duration) == "number" and duration >= 0 and duration <= 31536000 then
                            expires = timestamp + math.ceil(duration)
                        end
                        if expires then
                            stored.cooldowns[recipe] = expires
                            stored.cooldownObservedAt = stored.cooldownObservedAt or {}
                            stored.cooldownObservedAt[recipe] = timestamp
                        end
                    end
                end
            end
        end
    end
end

local function carriedContainers()
    local bags = Enum and Enum.BagIndex
    if not bags then return end
    local ids = {}
    for _, key in ipairs({"Backpack","Bag_1","Bag_2","Bag_3","Bag_4","ReagentBag"}) do
        if bags[key] == nil then return end
        ids[#ids + 1] = bags[key]
    end
    return ids
end

local function characterBank()
    local kind = Enum and Enum.BankType and Enum.BankType.Character
    local bank = C_Bank
    if not kind or not bank or not BankFrame or not confirms(BankFrame.IsShown, true, BankFrame)
        or not confirms(bank.CanUseBank, true, kind) then return end
    local ids = read(bank.FetchPurchasedBankTabIDs, kind)
    local purchased = number(read(bank.FetchNumPurchasedBankTabs, kind), 0, 30)
    if not visible(ids) or type(ids) ~= "table" or not purchased or purchased < 1 or #ids ~= purchased or not Enum.BagIndex then return end
    local first, last = Enum.BagIndex.CharacterBankTab_1, Enum.BagIndex.CharacterBankTab_9
    if not first or not last then return end
    local seen = {}
    for _, id in ipairs(ids) do
        if not number(id, first, last) or seen[id] then return end
        seen[id] = true
    end
    return ids
end

local function emptyBagSlot(bag)
    local slot = number(read(C_Container.ContainerIDToInventoryID, bag), 1, 1000)
    if not slot or type(GetInventoryItemID) ~= "function" then return false end
    local ok, item = pcall(GetInventoryItemID, "player", slot)
    return ok and visible(item) and item == nil
end

local function itemBinding(info, item)
    if not visible(info.isBound) then return "unknown" end
    if info.isBound == false then return "unbound" end
    if info.isBound ~= true or not C_Item or type(C_Item.GetItemInfo) ~= "function" then return "unknown" end
    local function bindType() return select(14, C_Item.GetItemInfo(item)) end
    local policy = number(read(bindType), 0, 9)
    -- Account-bound and new binding types cannot be classified as soulbound by isBound alone.
    if policy == 1 or policy == 2 or policy == 3 then return "soulbound" end
    return "unknown"
end

-- Only a positively observed, carried device can establish its availability.
-- The client reports item cooldown start in GetTime() seconds, not server time.
local function observeShaker(row, timestamp)
    local start, duration, enabled = read(C_Container.GetItemCooldown, 15846)
    if not visible(start) or not visible(duration) or not visible(enabled) or enabled ~= 1 then return end
    if type(start) ~= "number" or type(duration) ~= "number" or start < 0 or duration < 0 or duration > 31536000 then return end
    local remaining = 0
    if duration > 0 then
        local uptime = read(GetTime)
        if not visible(uptime) or type(uptime) ~= "number" or start <= 0 or uptime < start then return end
        remaining = math.max(0, math.ceil(start + duration - uptime))
    elseif start ~= 0 then return end
    row.deviceCooldowns = row.deviceCooldowns or {}
    row.deviceCooldowns[15846] = {observedAt = timestamp, expiresAt = timestamp + remaining}
end

local function scan(row, location, ids, timestamp)
    if not ids or not C_Container then return end
    local items, totals, complete = {}, {}, true
    for _, bag in ipairs(ids) do
        local size = number(read(C_Container.GetContainerNumSlots, bag), 0, 2048)
        local free = number(read(C_Container.GetContainerNumFreeSlots, bag), 0, 2048)
        if not size or not free or size < free or (size == 0 and (location == "bank" or bag == Enum.BagIndex.Backpack or not emptyBagSlot(bag))) then
            complete = false
        else
            local occupied = 0
            for slot = 1, size do
                local info = read(C_Container.GetContainerItemInfo, bag, slot)
                if visible(info) and type(info) == "table" then
                    local item = number(info.itemID, 1, 2147483647)
                    local quantity = number(info.stackCount, 1, 2147483647)
                    if item and quantity then
                        occupied = occupied + 1
                        if location == "bags" and item == 15846 then observeShaker(row, timestamp) end
                        local binding = itemBinding(info, item)
                        local key = tostring(item) .. ":" .. binding
                        if not totals[key] then
                            totals[key] = {itemId = item, quantity = 0, binding = binding}
                            items[#items + 1] = totals[key]
                        end
                        totals[key].quantity = totals[key].quantity + quantity
                    else complete = false end
                end
            end
            if occupied ~= size - free then complete = false end
        end
    end
    -- Keep both the last exact count and the timestamp of any newer incomplete scan.
    local previous = row.inventory[location]
    if not complete and previous and previous.complete then
        if timestamp > previous.observedAt then previous.partialAt = timestamp end
        return
    end
    row.inventory[location] = {observedAt = timestamp, complete = complete, items = items}
end

local queued = {}
local function collect()
    local work = queued
    queued = {}
    local row, timestamp = player()
    if not row then return end
    if work.professions or work.recipes then
        local bySkill = observeProfessions(row, timestamp)
        if work.recipes then observeRecipes(bySkill, timestamp) end
    end
    if work.bags then scan(row, "bags", carriedContainers(), timestamp) end
    if work.bank then scan(row, "bank", characterBank(), timestamp) end
end

local function onEvent(_, event)
    local scheduled = next(queued) ~= nil
    queued.identity = true
    if event == "PLAYER_LOGIN" or event == "PLAYER_LOGOUT" then
        queued.professions, queued.bags, queued.bank, queued.recipes = true, true, true, true
    elseif event == "TRADE_SKILL_LIST_UPDATE" or event == "TRADE_SKILL_DATA_SOURCE_CHANGED" or event == "TRADE_SKILL_SHOW" then
        queued.recipes = true
    elseif event == "SKILL_LINES_CHANGED" then
        queued.professions = true
    elseif event == "BAG_UPDATE_COOLDOWN" or event == "BAG_UPDATE_DELAYED" or event == "BAG_CONTAINER_UPDATE" then
        queued.bags, queued.bank = true, true
    elseif event == "PLAYER_INTERACTION_MANAGER_FRAME_SHOW" or event == "PLAYERBANKSLOTS_CHANGED" or event == "BANKFRAME_OPENED" then
        queued.bank = true
    end
    if event == "PLAYER_LOGOUT" or not C_Timer or not C_Timer.After then collect()
    elseif not scheduled then C_Timer.After(0.3, collect) end
end

local frame = CreateFrame("Frame")
for _, event in ipairs({"PLAYER_LOGIN","PLAYER_LOGOUT","PLAYER_MONEY","PLAYER_LEVEL_UP","SKILL_LINES_CHANGED",
    "TRADE_SKILL_SHOW","TRADE_SKILL_LIST_UPDATE","TRADE_SKILL_DATA_SOURCE_CHANGED","BAG_UPDATE_COOLDOWN","BAG_UPDATE_DELAYED","BAG_CONTAINER_UPDATE",
    "PLAYER_INTERACTION_MANAGER_FRAME_SHOW","PLAYERBANKSLOTS_CHANGED","BANKFRAME_OPENED"}) do
    pcall(frame.RegisterEvent, frame, event)
end
frame:SetScript("OnEvent", onEvent)
