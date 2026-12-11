require "/npcs/outpost/spacebound_room_walk.lua"

function init()
  npc.setInteractive(true)
  npc.setDamageTeam({ type = "ghostly" })
  self.greetTimer = 2.0
  self.lastGreeted = {}
  -- Anda livremente dentro da sua área no salão da Loja de Naves (sem sobrepor a Máquina VR!)
  RoomWalk.init(self, 3.0, 2.5)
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
        self.greetTimer = 10.0
        npc.say("Bem-vindo a SpawnPlanet! Fale comigo [E] para abrir a Loja de Naves!")
      end
    end
  end
  RoomWalk.update(self, dt, targetPos)
end

function interact(args)
  RoomWalk.pauseForTalk(self, 6.0)
  if args and args.sourceId then
    local targetPos = world.entityPosition(args.sourceId)
    local pos = mcontroller.position()
    if targetPos and pos then
      mcontroller.controlFace(targetPos[1] >= pos[1] and 1 or -1)
    end
  end
  npc.say("Confira nossa Loja de Naves prontas para navegar!")
  local shopConfig = root.assetJson("/interface/scripted/shipshop/shipshop.config")
  return { "ScriptPane", shopConfig }
end
