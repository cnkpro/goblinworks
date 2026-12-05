-- Synthetic client APIs. This suite never reads a player's SavedVariables.
local event, now, region, external, bankOpen, phases = nil, 1700000000, "US", false, false, 1
local uid = "Player-1-0000FACE"
local seen = {}
function CreateFrame()
    return {SetScript=function(_, script, fn) assert(script=="OnEvent");event=fn end,
        RegisterEvent=function(_,name) seen[name]=true end}
end
function GetServerTime() return now end
function UnitGUID() return uid end
function UnitName() return "Fixture" end
function GetRealmName() return "Test Realm" end
function UnitFactionGroup() return "Horde" end
function UnitRace() return "Orc" end
function UnitClass() return "Hunter" end
function UnitLevel() return 60 end
function GetMoney() return 0 end
function GetCurrentRegionName() return region end
function GetProfessions() return 21, nil, nil, nil, 25 end
function GetProfessionInfo(index)
    if index==21 then return "Pieles", nil, 300, 300, nil, nil, 165 end
    if index==25 then return "Cuisson", nil, 210, 225, nil, nil, 185 end
end
local cooldownFailure = false
C_TradeSkillUI = {
    IsTradeSkillReady=function() return true end, IsTradeSkillGuild=function() return false end,
    IsTradeSkillGuildMember=function() return false end, IsTradeSkillLinked=function() return external end,
    IsNPCCrafting=function() return false end, IsRuneforging=function() return false end,
    GetBaseProfessionInfo=function() return {professionID=185} end,
    GetFilteredRecipeIDs=function() return phases==1 and {2538, 2540, 7751, 9999} or {7827} end,
    GetRecipeInfo=function(id) return {recipeID=id, learned=id~=9999} end,
    GetRecipeCooldown=function(id)
        if id==2538 then return 42, false, 0 end
        if id==2540 then return 100, false, 1 end
        if id==7751 or cooldownFailure then error("data incomplete") end
        return nil
    end
}
Enum={BagIndex={Backpack=0,Bag_1=1,Bag_2=2,Bag_3=3,Bag_4=4,ReagentBag=5,CharacterBankTab_1=6,CharacterBankTab_9=14},BankType={Character=0,Account=2}}
BankFrame={IsShown=function() return bankOpen end}
C_Bank={CanUseBank=function(kind) return bankOpen and kind==0 end,
    FetchPurchasedBankTabIDs=function(kind) assert(kind==0);return {6} end,FetchNumPurchasedBankTabs=function() return 1 end}
local brokenSlot=false
C_Container={
    GetContainerNumSlots=function(bag) if bag==0 then return 4 elseif bag==6 then return 1 else return 0 end end,
    GetContainerNumFreeSlots=function(bag) return bag==0 and 1 or 0 end,
    ContainerIDToInventoryID=function(bag) return bag+20 end,
    GetContainerItemInfo=function(bag,slot)
        if bag==0 then
            if slot==1 then return {itemID=8170, stackCount=3, isBound=false} end
            if slot==2 and not brokenSlot then return {itemID=8170, stackCount=7, isBound=false} end
            if slot==3 then return {itemID=14342, stackCount=1, isBound=true} end
        elseif bag==6 then return {itemID=14256, stackCount=4, isBound=true} end
    end
}
function GetInventoryItemID() return nil end
C_Item={GetItemInfo=function(id)
    return "item",nil,nil,nil,nil,nil,nil,nil,nil,nil,nil,nil,nil,id==14342 and 1 or 8
end}
assert(loadfile("addon/Goblinworks/CharacterExport.lua"))()
assert(seen.PLAYER_LOGOUT and seen.TRADE_SKILL_LIST_UPDATE)
event(nil,"PLAYER_LOGIN")
local player=GoblinworksAccountData.characters[uid]
assert(GoblinworksAccountData.version==1 and player.region=="NA" and player.goldCopper==0)
assert(player.professions.Leatherworking.kind=="primary" and player.professions.Cooking.kind=="secondary")
local recipes=player.professions.Cooking
assert(recipes.learned[2538] and not recipes.learned[9999])
assert(recipes.cooldowns[2538]==now+42 and recipes.cooldowns[2540]==now and recipes.cooldowns[7751]==nil)
assert(player.inventory.bags.complete and #player.inventory.bags.items==2)
assert(player.inventory.bags.items[1].itemId==8170 and player.inventory.bags.items[1].quantity==10)
assert(player.inventory.bags.items[2].binding=="soulbound" and player.inventory.bank==nil)
assert(recipes.cooldownObservedAt[2538]==now and recipes.cooldownObservedAt[7751]==nil)
local before=recipes.cooldownObservedAt[2538]
now=now+100
event(nil,"SKILL_LINES_CHANGED")
assert(recipes.cooldownObservedAt[2538]==before)
external=true;phases=2
event(nil,"TRADE_SKILL_LIST_UPDATE")
assert(not recipes.learned[7827])
external=false
event(nil,"TRADE_SKILL_LIST_UPDATE")
assert(recipes.learned[7827] and recipes.learned[2538] and recipes.cooldowns[7827]==now)
bankOpen=true
event(nil,"PLAYER_INTERACTION_MANAGER_FRAME_SHOW")
assert(player.inventory.bank.complete and player.inventory.bank.items[1].itemId==14256)
assert(player.inventory.bank.items[1].binding=="unknown")
bankOpen=false; brokenSlot=true; now=now+100
event(nil,"PLAYER_LOGOUT")
assert(player.inventory.bank.observedAt==now-100)
assert(player.inventory.bags.observedAt==now-200 and player.inventory.bags.items[1].quantity==10)
assert(player.inventory.bags.partialAt==now and player.inventory.bank.partialAt==nil)
now=now+1;brokenSlot=false
event(nil,"BAG_UPDATE_DELAYED")
assert(player.inventory.bags.observedAt==now and player.inventory.bags.partialAt==nil)
local getInfo=C_Container.GetContainerItemInfo
C_Container.GetContainerItemInfo=function(bag,slot)
    if bag==0 and slot==1 then return {itemID=15846,stackCount=1,isBound=false} end
    return getInfo(bag,slot)
end
function GetTime() return 500 end
C_Container.GetItemCooldown=function(id) assert(id==15846);return 400,255600,1 end
event(nil,"BAG_UPDATE_COOLDOWN")
assert(player.deviceCooldowns[15846].observedAt==now and player.deviceCooldowns[15846].expiresAt==now+255500)
now=now+10
C_Container.GetItemCooldown=function() return 0,0,0 end
event(nil,"BAG_UPDATE_COOLDOWN")
assert(player.deviceCooldowns[15846].observedAt==now-10)
C_Container.GetItemCooldown=function() return 0,0,1 end
event(nil,"BAG_UPDATE_COOLDOWN")
assert(player.deviceCooldowns[15846].expiresAt==now)
C_Container.GetContainerItemInfo=getInfo
brokenSlot=true
uid="Player-2-0000F00D"
region="EU"; GetMoney=nil; C_TradeSkillUI.IsTradeSkillLinked=nil
event(nil,"PLAYER_LOGIN")
local other=GoblinworksAccountData.characters[uid]
assert(other.region=="EU" and not other.goldCopper and not other.inventory.bags.complete)
assert(not other.professions.Cooking.learned[7827] and other.inventory.bank==nil)
uid="Player-3-0000F00D";region="KR"
event(nil,"PLAYER_LOGIN")
assert(not GoblinworksAccountData.characters[uid])
GoblinworksAccountData={version=999};region="EU"
event(nil,"PLAYER_LOGIN")
assert(GoblinworksAccountData.version==999 and GoblinworksAccountData.characters==nil)
print("Character export passes with sparse professions, guarded recipe views, binding, partial scans and retained bank observations.")
