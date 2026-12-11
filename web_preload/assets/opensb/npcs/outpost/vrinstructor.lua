function init()
  npc.setInteractive(true)
  npc.setDamageTeam({ type = "ghostly" })
  self.greetTimer = 1.0
  self.greeted = false
end

function update(dt)
  self.greetTimer = math.max(0, (self.greetTimer or 0) - dt)
  local pos = mcontroller.position()
  local players = world.entityQuery(pos, 16, { includedTypes = { "player" }, order = "nearest" })
  if #players > 0 then
    local targetPos = world.entityPosition(players[1])
    if targetPos then
      mcontroller.controlFace(targetPos[1] >= pos[1] and 1 or -1)
    end
    if not self.greeted and self.greetTimer <= 0 then
      self.greeted = true
      npc.say("Simulador VR pronto! Fale comigo [E] para fazer o Tutorial Básico e obter sua Licença de Piloto!")
    end
  end
end

function interact(args)
  npc.say("Iniciando interface do Simulador de Pilotagem VR!")
  local cfg = root.assetJson("/interface/scripted/vrtutorial/vrtutorial.config")
  return { "ScriptPane", cfg }
end
