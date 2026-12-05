-- SPDX-License-Identifier: MIT
-- Blizzard's profession recipe IDs are spell IDs. Each indexed record represents one craft.
local _, addon = ...
local data = type(GoblinworksSnapshot) == "table" and GoblinworksSnapshot or {}
local supported = data.schema == 1
local bySpell, byOutput, ambiguous = {}, {}, {}
local function index(map, id, row)
    if type(id) == "number" and id > 0 then
        map[id] = map[id] and ambiguous or row
    end
end
if supported then
    for _, row in pairs(data.recipes or {}) do
        index(bySpell, row.spell, row)
        index(byOutput, row.output, row)
    end
end

local function safeID(value)
    if issecretvalue and issecretvalue(value) then return nil end
    return type(value) == "number" and value > 0 and value or nil
end

local function money(copper)
    local total = math.abs(copper)
    local g, s, c = math.floor(total / 10000), math.floor(total / 100) % 100, total % 100
    local parts = {}
    if g > 0 then parts[#parts+1] = g .. "g" end
    if s > 0 then parts[#parts+1] = s .. "s" end
    if c > 0 or #parts == 0 then parts[#parts+1] = c .. "c" end
    return (copper < 0 and "-" or "") .. table.concat(parts, " ")
end

local function priceText(row)
    if not supported then return "Update the Goblinworks desktop app and addon together." end
    if (data.snapshotTime or 0) <= 0 then return "Waiting for a desktop market snapshot." end
    if row == ambiguous then return "Multiple recipes. Open a specific recipe in Goblinworks." end
    if not row then return "This recipe is outside the desktop catalog." end
    if type(row.cost) == "number" and type(row.net) == "number" then
        local profit = row.net - row.cost
        local color = profit > 0 and "ff7ad5a3" or profit < 0 and "ffff9990" or "ffe0d7c5"
        return "|c" .. color .. money(profit) .. "|r"
    end
    return "Unpriced" .. (row.reason and row.reason ~= "" and " · " .. row.reason:gsub("|", "||") or "")
end

local function marketText()
    if not supported or (data.snapshotTime or 0) <= 0 then return nil end
    local parts = {data.market or "Unknown market", data.basis == "ask" and "current ask" or "inferred sales (24h)"}
    local now = GetServerTime and GetServerTime() or time()
    if data.limited then parts[#parts+1] = "limited auction depth" end
    if data.pending and not data.limited then parts[#parts+1] = "previous snapshot, awaiting matching feeds" end
    if data.snapshotTime > now then parts[#parts+1] = "future snapshot time"
    elseif now - data.snapshotTime > 2 * 3600 then parts[#parts+1] = "stale snapshot"
    else parts[#parts+1] = "recent snapshot" end
    parts[#parts+1] = date("!%d %b %Y %H:%M UTC", data.snapshotTime)
    return table.concat(parts, " · ")
end

local prefix = "Goblinworks estimated profit per craft"
local function hasLine(tooltip)
    local name = tooltip:GetName()
    if not name then return false end
    for i = 1, tooltip:NumLines() do
        local font = _G[name .. "TextLeft" .. i]
        local text = font and font:GetText()
        if not (issecretvalue and issecretvalue(text))
            and type(text) == "string" and text:sub(1, #prefix) == prefix then return true end
    end
    return false
end

local function append(tooltip, row)
    if not tooltip or (tooltip.IsForbidden and tooltip:IsForbidden()) or hasLine(tooltip) then return end
    tooltip:AddLine(prefix .. " · " .. priceText(row), 1, .84, .48, true)
    local market = marketText()
    if market then tooltip:AddLine(market, .70, .76, .71, true) end
end

local function itemRow(itemID)
    if not itemID or not supported then return nil end
    local spell = data.recipeItems and data.recipeItems[itemID]
    if spell then return bySpell[spell] end
    return byOutput[itemID]
end

-- The primary getter's argument identifies the exact recipe even if another recipe creates the same item.
local function addData(tooltip, payload, isItem)
    if not payload or (tooltip.IsForbidden and tooltip:IsForbidden()) then return end
    local info = tooltip.GetPrimaryTooltipInfo and tooltip:GetPrimaryTooltipInfo()
    if info and info.tooltipData ~= payload then return end
    local getter = info and info.getterName
    local row
    if (getter == "GetRecipeResultItem" or getter == "GetRecipeResultItemForOrder") and info.getterArgs then
        local id = safeID(info.getterArgs[1])
        if id then row = bySpell[id] end
    end
    if not row then
        local id = safeID(payload.id)
        if id then
            if isItem then row = itemRow(id) else row = bySpell[id] end
        end
    end
    if row then append(tooltip, row) end
end

local function legacyTooltips(tooltip)
    if not tooltip or not tooltip.HasScript then return end
    if tooltip:HasScript("OnTooltipSetItem") and tooltip.GetItem then
        tooltip:HookScript("OnTooltipSetItem", function(self)
            local _, link = self:GetItem()
            local row = link and itemRow(tonumber(link:match("item:(%d+)")))
            if row then append(self, row) end
        end)
    end
    if tooltip:HasScript("OnTooltipSetSpell") and tooltip.GetSpell then
        tooltip:HookScript("OnTooltipSetSpell", function(self)
            local _, second, third = self:GetSpell()
            local row = bySpell[safeID(third) or safeID(second)]
            if row then append(self, row) end
        end)
    end
end

local function onRecipeEnter(_, button, element)
    local recipe = element and element.recipeInfo
    local id = recipe and safeID(recipe.recipeID)
    if not id or not GameTooltip or GameTooltip:IsForbidden() then return end
    if not GameTooltip:IsOwned(button) and not (button.Label and GameTooltip:IsOwned(button.Label)) then
        GameTooltip:SetOwner(button, "ANCHOR_RIGHT")
        GameTooltip:SetText(recipe.name or "Recipe")
    end
    append(GameTooltip, bySpell[id])
    GameTooltip:Show()
end

local hookedForm
local function attachDescription()
    local page = ProfessionsFrame and ProfessionsFrame.CraftingPage
    local form = page and page.SchematicForm
    if not form or form == hookedForm or not form.UpdateRecipeDescription then return end
    hookedForm = form
    hooksecurefunc(form, "UpdateRecipeDescription", function(self)
        local recipe = self.currentRecipeInfo
        local id = recipe and safeID(recipe.recipeID)
        if not id or self.isInspection or self.isRecraftOverride or
            (self.transaction and self.transaction:IsRecraft()) or
            (ProfessionsUtil and ProfessionsUtil.IsCraftingMinimized and ProfessionsUtil.IsCraftingMinimized()) then return end
        local label = self.Description
        if not label then return end
        local before = label:GetText() or ""
        if before:find(prefix, 1, true) then return end
        local market = marketText()
        local line = "|cffffd479" .. prefix .. "|r · " .. priceText(bySpell[id])
        local text = (before ~= "" and before .. "\n" or "") .. line
        if market then text = text .. "\n|cffb4c3b9" .. market .. "|r" end
        label:SetText(text)
        label:SetWidth(self:GetDescriptionWidth())
        label:SetHeight(600)
        label:SetHeight(label:GetStringHeight() + 1)
        label:Show()
    end)
end

if TooltipDataProcessor and TooltipDataProcessor.AddTooltipPostCall and Enum and Enum.TooltipDataType then
    TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Item, function(t, p) addData(t, p, true) end)
    TooltipDataProcessor.AddTooltipPostCall(Enum.TooltipDataType.Spell, function(t, p) addData(t, p, false) end)
else
    legacyTooltips(GameTooltip)
    legacyTooltips(ItemRefTooltip)
end
if EventRegistry and EventRegistry.RegisterCallback then
    EventRegistry:RegisterCallback("Professions.RecipeListOnEnter", onRecipeEnter, addon)
end
local events = CreateFrame("Frame")
events:RegisterEvent("ADDON_LOADED")
events:RegisterEvent("TRADE_SKILL_SHOW")
events:SetScript("OnEvent", attachDescription)
attachDescription()

SLASH_GOBLINWORKS1 = "/goblinworks"
SlashCmdList.GOBLINWORKS = function(message)
    if type(message) == "string" and message:lower():match("^%s*tasks%s*$") then
        local guid = UnitGUID and UnitGUID("player")
        local rows = guid and type(GoblinworksSnapshot) == "table" and GoblinworksSnapshot.checklist
        local tasks = type(rows) == "table" and rows[guid]
        print("Goblinworks · ready tasks at last desktop sync. Confirm completed work in the desktop app.")
        if type(tasks) ~= "table" or #tasks == 0 then
            print("No ready tasks exported for this linked character and market.")
        else
            for i = 1, math.min(12, #tasks) do print("  [ ] " .. tasks[i]) end
        end
        return
    end
    local market = marketText()
    if market then
        print("Goblinworks · " .. market .. ". Use /reload after the desktop app syncs.")
    else
        print("Goblinworks · " .. priceText(nil) .. " Open the desktop app, connect your WoW folder and market, then use /reload.")
    end
end
