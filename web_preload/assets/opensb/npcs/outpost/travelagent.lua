require "/npcs/outpost/spacebound_room_walk.lua"

function init()
  npc.setInteractive(true)
  npc.setDamageTeam({ type = "ghostly" })
  self.greetTimer = 5.0
  self.lastGreeted = {}
  -- Anda dentro da sua área na praça de Viagem Rápida
  RoomWalk.init(self, 2.0, 3.0)
end

function update(dt)
  self.greetTimer = math.max(0, (self.greetTimer or 0) - dt)
  local pos = mcontroller.position()
  local players = world.entityQuery(pos, 9, { includedTypes = { "player" }, order = "nearest" })
  local targetPos = nil
  if #players > 0 then
    local target = players[1]
    targetPos = world.entityPosition(target)
    if self.greetTimer <= 0 then
      local now = world.time()
      if not self.lastGreeted[target] or (now - self.lastGreeted[target]) > 55 then
        self.lastGreeted[target] = now
        self.greetTimer = 10.0
        npc.say("Viagem Rápida para 5 planetas do Sistema Solar! Fale comigo [E]!")
      end
    end
  end
  RoomWalk.update(self, dt, targetPos)
end

function interact(args)
  RoomWalk.pauseForTalk(self, 6.0)
  npc.say("Escolha um dos 5 planetas do sistema solar para viagem rápida!")
  return { "ScriptPane", root.assetJson("/interface/scripted/fasttravel/fasttravel.config") }
end
