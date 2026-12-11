require "/npcs/outpost/spacebound_room_walk.lua"

function init()
  npc.setInteractive(true)
  npc.setDamageTeam({ type = "ghostly" })
  self.greetTimer = 4.0
  self.lastGreeted = {}
  -- Passeia dentro da ala esquerda sem cruzar a Máquina VR
  RoomWalk.init(self, 3.5, 3.5)
end

function update(dt)
  self.greetTimer = math.max(0, (self.greetTimer or 0) - dt)
  local pos = mcontroller.position()
  local players = world.entityQuery(pos, 8, { includedTypes = { "player" }, order = "nearest" })
  local targetPos = nil
  if #players > 0 then
    local target = players[1]
    targetPos = world.entityPosition(target)
    if self.greetTimer <= 0 then
      local now = world.time()
      if not self.lastGreeted[target] or (now - self.lastGreeted[target]) > 60 then
        self.lastGreeted[target] = now
        self.greetTimer = 12.0
        npc.say("Perdeu ou teve sua nave apreendida? Fale comigo [E] para o Seguro de Naves!")
      end
    end
  end
  RoomWalk.update(self, dt, targetPos)
end

function interact(args)
  RoomWalk.pauseForTalk(self, 6.0)
  npc.say("Abrindo painel do Seguro e Liberação de Naves do SpaceBound!")
  return { "ScriptPane", root.assetJson("/interface/scripted/shipinsurance/shipinsurance.config") }
end
