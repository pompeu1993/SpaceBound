require "/scripts/util.lua"
require "/quests/scripts/questutil.lua"

function init()
  storage.complete = storage.complete or false
  self.compassUpdate = config.getParameter("compassUpdate", 0.5)
  self.descriptions = config.getParameter("descriptions")

  self.techstationUid = config.getParameter("techstationUid")

  self.state = FSM:new()
  if player.shipUpgrades().shipLevel > 0 then
    storage.complete = true
    self.state:set(wakeSail)
  elseif storage.complete then
    self.state:set(wakeSail)
  else
    self.state:set(wakePlayer)
  end
end

function questInteract(entityId)
  if self.onInteract then
    return self.onInteract(entityId)
  end
end

function questStart()
  if player.shipUpgrades().shipLevel > 0 then
    storage.complete = true
    quest.complete()
  end
end

function update(dt)
  self.state:update(dt)

  if storage.complete then
    quest.complete()
  end
end

function wakePlayer()
  quest.setCompassDirection(nil)
  quest.setObjectiveList({
    {self.descriptions.wakePlayer, false}
  })

  -- Try to lounge in the teleporter for a bit
  util.wait(1.0, function()
    local teleporters = world.entityQuery(mcontroller.position(), 100, {includedTypes = {"object"}})
    teleporters = util.filter(teleporters, function(entityId)
      if string.find(world.entityName(entityId), "teleporterTier0") then
        return true
      end
    end)
    if #teleporters > 0 then
      player.lounge(teleporters[1])
      return true
    end
  end)

  util.wait(2.0)

  world.sendEntityMessage(self.techstationUid, "wakePlayer")

  local findTechStation = util.uniqueEntityTracker(self.techstationUid, self.compassUpdate)
  while true do
    questutil.pointCompassAt(findTechStation())

    local shipUpgrades = player.shipUpgrades()
    if shipUpgrades.shipLevel > 0 or not player.introComplete() then
        self.onInteract = nil
        player.upgradeShip(config.getParameter("shipUpgrade"))
        storage.complete = true
        self.state:set(wakeSail)
    end
    coroutine.yield()
  end
end

function wakeSail()
  quest.setCompassDirection(nil)
  quest.setObjectiveList({
    {self.descriptions.wakeSail, false}
  })

  util.wait(1.0, function()
    local teleporters = world.entityQuery(mcontroller.position(), 100, {includedTypes = {"object"}})
    teleporters = util.filter(teleporters, function(entityId)
      if string.find(world.entityName(entityId), "teleporter") then
        return true
      end
    end)
    if #teleporters > 0 then
      mcontroller.setPosition(vec2.add(world.entityPosition(teleporters[1]), {0, 1}))
      return true
    end
  end)

  quest.complete()
end

function questComplete()
  questutil.questCompleteActions()
end

