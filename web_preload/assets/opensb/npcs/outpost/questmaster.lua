require "/npcs/outpost/spacebound_room_walk.lua"

function init()
  npc.setInteractive(true)
  npc.setDamageTeam({ type = "ghostly" })
  self.greetTimer = 3.0
  self.lastGreeted = {}
  -- Anda dentro da praça aberta de Missões
  RoomWalk.init(self, 2.5, 3.5)
end

function update(dt)
  self.greetTimer = math.max(0, (self.greetTimer or 0) - dt)
  local pos = mcontroller.position()
  local players = world.entityQuery(pos, 10, { includedTypes = { "player" }, order = "nearest" })
  local targetPos = nil
  if #players > 0 then
    local target = players[1]
    targetPos = world.entityPosition(target)
    if self.greetTimer <= 0 then
      local now = world.time()
      if not self.lastGreeted[target] or (now - self.lastGreeted[target]) > 50 then
        self.lastGreeted[target] = now
        self.greetTimer = 9.0
        npc.say("Missões do Trade Post para ganhar Pixels! Caça, Mineração e Fabricação [E]!")
      end
    end
  end
  RoomWalk.update(self, dt, targetPos)
end

function interact(args)
  RoomWalk.pauseForTalk(self, 6.0)
  npc.say("Escolha um contrato de Caça, Mineração ou Fabricação para ganhar Pixels!")
  return { "ScriptPane", root.assetJson("/interface/scripted/missionboard/missionboard.config") }
end
