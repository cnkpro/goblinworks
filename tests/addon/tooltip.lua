-- Run from the repository root with Lua 5.1 or LuaJIT.
local luaPath = "addon/Goblinworks/Goblinworks.lua"
local loadAddon = assert(loadfile(luaPath))
local now = 1800000000
GetServerTime = function() return now end
time, date = os.time, os.date
SlashCmdList = {}
Enum = {TooltipDataType = {Item = 1, Spell = 2}}
local calls, events = {}, {}
TooltipDataProcessor = {
    AddTooltipPostCall = function(kind, callback) calls[kind] = callback end,
}
EventRegistry = {
    RegisterCallback = function(_, event, callback, owner)
        events[event] = function(...) return callback(owner, ...) end
    end,
}
function hooksecurefunc(object, key, follow)
    local original = assert(object[key])
    object[key] = function(...)
        original(...)
        follow(...)
    end
end
function CreateFrame()
    return {RegisterEvent = function() end, SetScript = function() end}
end

local function tooltip(name)
    local tip = {lines = {}}
    function tip:GetName() return name end
    function tip:IsForbidden() return false end
    function tip:NumLines() return #self.lines end
    function tip:GetPrimaryTooltipInfo() return self.info end
    function tip:IsOwned(owner) return self.owner == owner end
    function tip:SetOwner(owner) self.owner = owner; self.lines = {} end
    function tip:SetText(text) self.lines = {}; self:AddLine(text) end
    function tip:Show() self.shown = true end
    function tip:AddLine(text)
        self.lines[#self.lines+1] = text
        _G[name .. "TextLeft" .. #self.lines] = {GetText = function() return text end}
    end
    return tip
end
GameTooltip = tooltip("GameTooltip")

local description = {
    GetText = function(self) return self.text end,
    SetText = function(self, value) self.text = value end,
    SetHeight = function(self, value) self.height = value end,
    SetWidth = function(self, value) self.width = value end,
    GetStringHeight = function() return 55 end,
    Show = function(self) self.visible = true end,
}
local form = {
    Description = description,
    GetDescriptionWidth = function() return 305 end,
    UpdateRecipeDescription = function(self) self.Description:SetText("Description originale") end,
}
ProfessionsFrame = {CraftingPage = {SchematicForm = form}}
local function boot(snapshot)
    GoblinworksSnapshot = snapshot
    loadAddon("Goblinworks", {})
end
local function row(spell, output, cost, net, reason)
    return {spell = spell, output = output, cost = cost, net = net, reason = reason}
end
local snapshot = {
    schema = 1, snapshotTime = now, pending = false, limited = false, market = "EU · PvP · Horde", basis = "recent",
    recipes = {a = row(10, 23, 100, 100), b = row(11, 23, 50, 2700), c = row(12, 24, 20005, 0),
        d = row(13, 25, nil, nil, "Missing input."), e = row(14, 26, 500, 700), f = row(14, 27, 600, 900)},
    recipeItems = {[31] = 11},
}
boot(snapshot)
local function render(kind, id, getter, recipe)
    local tip = tooltip("MockTooltip")
    local data = {id = id}
    tip.info = {getterName = getter, getterArgs = {recipe}, tooltipData = data}
    calls[kind](tip, data)
    return tip, data
end
local function has(text, part)
    assert(type(text) == "string" and text:find(part, 1, true), "Expected " .. tostring(text) .. " to contain " .. part)
end
local scroll, payload = render(Enum.TooltipDataType.Item, 31)
has(scroll.lines[1],"26s 50c")
has(scroll.lines[1],"estimated profit per craft")
has(scroll.lines[2],"EU · PvP · Horde · inferred sales (24h) · recent snapshot")
calls[Enum.TooltipDataType.Item](scroll, payload)
assert(#scroll.lines == 2, "duplicate tooltip augmentation")
assert(#render(Enum.TooltipDataType.Item, 999).lines == 0, "ordinary unrelated items should be left alone")
has(render(Enum.TooltipDataType.Item, 23).lines[1], "Multiple recipes")
has(render(Enum.TooltipDataType.Item, 23, "GetRecipeResultItem", 10).lines[1], "0c")
has(render(Enum.TooltipDataType.Spell, 14).lines[1], "Multiple recipes")
has(render(Enum.TooltipDataType.Item, 24).lines[1], "-2g 5c")
has(render(Enum.TooltipDataType.Item, 25).lines[1], "Unpriced · Missing input.")
local tip = render(Enum.TooltipDataType.Item, 999)
calls[Enum.TooltipDataType.Item](tip, {id = 31})
assert(#tip.lines == 0, "nested tooltip data must not decorate an unrelated primary item")
form.currentRecipeInfo = {recipeID = 11}
form:UpdateRecipeDescription()
has(description.text,"Description originale\n")
has(description.text,"26s 50c")
assert(description.visible and description.height == 56 and description.width == 305)
local first = description.text
form:UpdateRecipeDescription()
assert(description.text == first, "recipe updates must be idempotent")
form.currentRecipeInfo = {recipeID = 12}
form:UpdateRecipeDescription()
has(description.text,"-2g 5c")
assert(not description.text:find("26s 50c", 1, true), "a previous recipe's quote remains")
form.isRecraftOverride = true
form:UpdateRecipeDescription()
assert(description.text == "Description originale")
local enter = events["Professions.RecipeListOnEnter"]
local button = {Label = {}}
enter(button, {recipeInfo = {recipeID = 11, name = "Nom de recette"}})
assert(GameTooltip.lines[1] == "Nom de recette")
has(GameTooltip.lines[2], "26s 50c")
assert(GameTooltip.shown)
snapshot.pending, snapshot.limited = true, true
now = now + 3*3600
has(render(1, 31).lines[2], "limited auction depth")
has(render(1, 31).lines[2], "stale snapshot")
local printed
local originalPrint = print
print = function(message) printed = message end
SlashCmdList.GOBLINWORKS()
local status = printed
UnitGUID = function() return "Player-fixture" end
GoblinworksSnapshot.checklist = {["Player-fixture"] = {"Buy 1 × Arcane Crystal"}, ["Player-other"] = {"Craft a bag"}}
SlashCmdList.GOBLINWORKS("tasks")
has(printed, "Buy 1")
UnitGUID = function() return "Player-third" end
SlashCmdList.GOBLINWORKS("tasks")
has(printed, "No ready tasks")
print = originalPrint
printed = status
has(printed, "UTC")
has(printed, "/reload")
assert(loadfile("addon/Goblinworks/Snapshot.lua"))()
boot(GoblinworksSnapshot)
GameTooltip = tooltip("GameTooltip")
enter = events["Professions.RecipeListOnEnter"]
enter(button, {recipeInfo = {recipeID = 10, name = "Recette"}})
has(GameTooltip.lines[2], "Waiting for a desktop market snapshot")
print("Goblinworks Lua tooltip, description, scroll and market status tests passed.")
